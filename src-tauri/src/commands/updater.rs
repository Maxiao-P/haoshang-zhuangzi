use serde::Serialize;
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc,
};
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct UpdateCheckResult {
    pub status: &'static str,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub date: Option<String>,
    pub notes: Option<String>,
    pub message: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct UpdateProgress {
    pub stage: &'static str,
    pub downloaded: u64,
    pub total: Option<u64>,
    pub percent: Option<u8>,
}

pub fn calc_percent(downloaded: u64, total: Option<u64>) -> Option<u8> {
    let total = total.filter(|&t| t > 0)?;
    Some(((downloaded.saturating_mul(100)) / total).min(100) as u8)
}

pub fn classify_update_error(raw: &str) -> (&'static str, String) {
    let lower = raw.to_lowercase();
    if lower.contains("404") || lower.contains("not found") || lower.contains("release json") {
        (
            "up_to_date",
            "暂未检测到更新包（若刚刚发布新版本，请稍等片刻再试）".into(),
        )
    } else if lower.contains("signature") || lower.contains("verify") {
        ("error", "更新包签名校验未通过，已自动中止安装以保障安全。".into())
    } else {
        (
            "offline",
            "未能连接到 GitHub 更新服务器（离线时不影响正常研读与备课）".into(),
        )
    }
}

#[tauri::command]
pub fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
pub async fn check_app_update(app: AppHandle) -> Result<UpdateCheckResult, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let updater = app
        .updater()
        .map_err(|e| format!("无法初始化更新服务：{e}"))?;
    match updater.check().await {
        Ok(Some(update)) => {
            let latest = update.version.clone();
            let date = update.date.map(|d| d.to_string());
            let notes = update.body.clone();
            Ok(UpdateCheckResult {
                status: "available",
                current_version: current,
                latest_version: Some(latest.clone()),
                date,
                notes,
                message: format!("发现新版本 v{latest}"),
            })
        }
        Ok(None) => Ok(UpdateCheckResult {
            status: "up_to_date",
            current_version: current,
            latest_version: None,
            date: None,
            notes: None,
            message: "当前已是最新版本".into(),
        }),
        Err(e) => {
            let (status, message) = classify_update_error(&e.to_string());
            Ok(UpdateCheckResult {
                status,
                current_version: current,
                latest_version: None,
                date: None,
                notes: None,
                message,
            })
        }
    }
}

#[tauri::command]
pub async fn install_app_update_and_restart(app: AppHandle) -> Result<(), String> {
    let updater = app
        .updater()
        .map_err(|e| format!("无法初始化更新服务：{e}"))?;
    let Some(update) = updater
        .check()
        .await
        .map_err(|e| classify_update_error(&e.to_string()).1)?
    else {
        return Err("当前已是最新版本，无需更新".into());
    };

    let downloaded = Arc::new(AtomicU64::new(0));
    let app_for_chunk = app.clone();
    let downloaded_for_chunk = Arc::clone(&downloaded);
    let app_for_finish = app.clone();

    let _ = app.emit(
        "update:progress",
        UpdateProgress {
            stage: "downloading",
            downloaded: 0,
            total: None,
            percent: Some(0),
        },
    );

    update
        .download_and_install(
            move |chunk_len, content_length| {
                let acc = downloaded_for_chunk.fetch_add(chunk_len as u64, Ordering::Relaxed)
                    + chunk_len as u64;
                let _ = app_for_chunk.emit(
                    "update:progress",
                    UpdateProgress {
                        stage: "downloading",
                        downloaded: acc,
                        total: content_length,
                        percent: calc_percent(acc, content_length),
                    },
                );
            },
            move || {
                let _ = app_for_finish.emit(
                    "update:progress",
                    UpdateProgress {
                        stage: "installing",
                        downloaded: 0,
                        total: None,
                        percent: Some(100),
                    },
                );
            },
        )
        .await
        .map_err(|e| format!("下载或安装更新失败：{}", classify_update_error(&e.to_string()).1))?;

    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percent_clamps_and_handles_zero() {
        assert_eq!(calc_percent(50, None), None);
        assert_eq!(calc_percent(50, Some(0)), None);
        assert_eq!(calc_percent(25, Some(100)), Some(25));
        assert_eq!(calc_percent(150, Some(100)), Some(100));
    }

    #[test]
    fn classifies_errors_in_friendly_chinese() {
        assert_eq!(classify_update_error("HTTP 404 Not Found").0, "up_to_date");
        assert_eq!(classify_update_error("signature verify failed").0, "error");
        assert_eq!(classify_update_error("dns lookup failed").0, "offline");
    }
}
