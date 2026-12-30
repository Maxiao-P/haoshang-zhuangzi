mod http;
mod routes;
mod schema;
#[cfg(test)]
mod tests;

use crate::{db, AppState};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value as V};
use std::{
    collections::VecDeque,
    fs,
    net::TcpListener,
    path::PathBuf,
    sync::{Arc, Mutex},
    thread,
};
use tauri::{AppHandle, Manager, State};
use tokio::sync::oneshot;

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(default, deny_unknown_fields)]
pub struct AgentBridgeScopes {
    pub read_canon_and_templates: bool,
    pub read_basket: bool,
    pub read_my_interpretations: bool,
    pub read_my_notes: bool,
    pub write_new_drafts: bool,
    pub update_existing_drafts: bool,
}
impl Default for AgentBridgeScopes {
    fn default() -> Self {
        Self {
            read_canon_and_templates: true,
            read_basket: true,
            read_my_interpretations: false,
            read_my_notes: false,
            write_new_drafts: true,
            update_existing_drafts: false,
        }
    }
}
type Logs = Arc<Mutex<VecDeque<V>>>;
#[derive(Serialize)]
pub struct AgentBridgeStatus {
    enabled: bool,
    running: bool,
    port: Option<u16>,
    base_url: Option<String>,
    token: Option<String>,
    scopes: AgentBridgeScopes,
    recent_logs: VecDeque<V>,
    discovery_path: PathBuf,
}
struct Running {
    port: u16,
    token: String,
    stop: oneshot::Sender<()>,
    worker: thread::JoinHandle<()>,
}
struct Bridge {
    discovery: PathBuf,
    scopes: AgentBridgeScopes,
    running: Option<Running>,
    logs: Logs,
    keys: Arc<Mutex<std::collections::HashMap<String, String>>>,
}
pub struct AgentBridgeState(Mutex<Bridge>);
impl AgentBridgeState {
    pub fn new(c: &Connection, home: PathBuf) -> db::Result<Self> {
        let saved: Option<String> = c
            .query_row(
                "SELECT value FROM app_meta WHERE key='agent_scopes'",
                [],
                |r| r.get(0),
            )
            .optional()?;
        Ok(Self(Mutex::new(Bridge {
            discovery: home.join(".haoshang/agent-bridge.json"),
            scopes: saved
                .map(|s| serde_json::from_str(&s))
                .transpose()?
                .unwrap_or_default(),
            running: None,
            logs: Logs::default(),
            keys: Default::default(),
        })))
    }
    pub fn shutdown(&self) {
        if let Ok(mut b) = self.0.lock() {
            b.stop()
        }
    }
}
impl Drop for Bridge {
    fn drop(&mut self) {
        self.stop()
    }
}
impl Bridge {
    fn status(&self) -> AgentBridgeStatus {
        let active = self.running.as_ref().filter(|r| !r.worker.is_finished());
        AgentBridgeStatus {
            enabled: active.is_some(),
            running: active.is_some(),
            port: active.map(|r| r.port),
            base_url: active.map(|r| format!("http://127.0.0.1:{}", r.port)),
            token: active.map(|r| r.token.clone()),
            scopes: self.scopes,
            recent_logs: self.logs.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            discovery_path: self.discovery.clone(),
        }
    }
    fn stop(&mut self) {
        if let Some(r) = self.running.take() {
            let _ = r.stop.send(());
            let _ = r.worker.join();
            let _ = fs::remove_file(&self.discovery);
        }
    }
    fn start(
        &mut self,
        path: PathBuf,
        app: Option<AppHandle>,
        ports: impl Iterator<Item = u16>,
        reuse: Option<String>,
    ) -> db::Result<()> {
        let listener = ports
            .filter_map(|p| TcpListener::bind(("127.0.0.1", p)).ok())
            .next()
            .ok_or("本机端口 17432–17452 不可用")?;
        listener.set_nonblocking(true)?;
        let port = listener.local_addr()?.port();
        let token = if let Some(token) = reuse {
            token
        } else {
            let mut bytes = [0u8; 32];
            getrandom::fill(&mut bytes).map_err(|_| "无法生成临时令牌")?;
            bytes.iter().map(|b| format!("{b:02x}")).collect()
        };
        let conn = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        conn.execute_batch("PRAGMA foreign_keys=ON;PRAGMA busy_timeout=3000;")?;
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()?;
        let tcp = {
            let _enter = runtime.enter();
            tokio::net::TcpListener::from_std(listener)?
        };
        let session = http::Session {
            port,
            token: token.clone(),
            scopes: self.scopes,
            logs: self.logs.clone(),
            app,
            conn: Mutex::new(conn),
            keys: self.keys.clone(),
        };
        let (stop, rx) = oneshot::channel();
        let dir = self.discovery.parent().ok_or("无法定位发现文件")?;
        fs::create_dir_all(dir)?;
        let mut file = tempfile::NamedTempFile::new_in(dir)?;
        serde_json::to_writer_pretty(
            &mut file,
            &json!({"app":"haoshang","version":env!("CARGO_PKG_VERSION"),"running":true,"base_url":format!("http://127.0.0.1:{port}"),"scopes":self.scopes,"updated_at":db::now()}),
        )?;
        let worker = thread::Builder::new()
            .name("haoshang-agent".into())
            .spawn(move || {
                runtime.block_on(async move {
                    tokio::spawn(http::serve(tcp, Arc::new(session)));
                    let _ = rx.await;
                });
            })?;
        self.running = Some(Running {
            port,
            token,
            stop,
            worker,
        });
        if let Err(e) = file.persist(&self.discovery) {
            self.stop();
            return Err(e.into());
        }
        Ok(())
    }
}
#[tauri::command]
pub fn get_agent_bridge_status(
    bridge: State<'_, AgentBridgeState>,
) -> Result<AgentBridgeStatus, String> {
    Ok(bridge.0.lock().map_err(|_| "服务锁异常")?.status())
}
#[tauri::command]
pub fn configure_agent_bridge(
    app: AppHandle,
    store: State<'_, AppState>,
    bridge: State<'_, AgentBridgeState>,
    enabled: bool,
    scopes: AgentBridgeScopes,
    rotate_token: Option<bool>,
) -> Result<AgentBridgeStatus, String> {
    let mut b = bridge.0.lock().map_err(|_| "服务锁异常")?;
    // Revocation must work even when persisting preferences fails.
    if !enabled {
        b.stop();
        b.keys = Default::default();
    }
    store.query(|c|{c.execute("INSERT INTO app_meta VALUES('agent_scopes',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[serde_json::to_string(&scopes)?])?;Ok(())})?;
    let rotate = rotate_token.unwrap_or(false);
    if enabled && !rotate && b.scopes == scopes && b.status().running {
        return Ok(b.status());
    }
    let prev = b.status().token.filter(|_| !rotate);
    b.stop();
    b.scopes = scopes;
    if enabled {
        b.start(store.path.clone(), Some(app), 17432..=17452, prev)
            .map_err(|e| e.to_string())?
    }
    Ok(b.status())
}
#[derive(Serialize)]
pub struct ExportSkillResult {
    path: PathBuf,
    prompt_snippet: String,
}
#[tauri::command]
pub fn export_agent_skill_file(
    app: AppHandle,
    target_dir: Option<String>,
) -> Result<ExportSkillResult, String> {
    let dir = match target_dir {
        Some(d) if !d.trim().is_empty() => PathBuf::from(d),
        _ => app.path().document_dir().map_err(|e| e.to_string())?,
    };
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join("haoshang-ppt-agent-SKILL.md");
    let mut tmp = tempfile::NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
    std::io::Write::write_all(&mut tmp, include_bytes!("skill.md")).map_err(|e| e.to_string())?;
    tmp.persist(&path).map_err(|e| e.to_string())?;
    Ok(ExportSkillResult{path,prompt_snippet:"请按 haoshang-ppt-agent-SKILL.md 读取濠上 schema，在授权范围内制作课件。先预检，再提交新草稿，返回课程编号。".into()})
}
