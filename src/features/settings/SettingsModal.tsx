import { AgentPanel } from './AgentPanel';
import { SettingsColophon } from '../../components/CreatorColophon';
import { Archive, FolderOpen, Save, Plug, RefreshCw, Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { B, Modal, useTask, toast } from '../../lib/ui';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useUpdateStore } from '../../stores/useUpdateStore';
import { callCommand } from '../../lib/tauriApi';

const shortcuts = [
  ['Ctrl+K', '搜索书房'],
  ['Alt+↑/↓', '切换小节'],
  ['Ctrl+S', '立即保存'],
  ['←/→', '书架挑书'],
  ['?', '演播快捷键'],
  ['Esc', '关闭设置'],
];

function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

export function SettingsModal({ close }: { close: () => void }) {
  const { settings: s, updateSettings } = useSettingsStore(),
    { busy, run } = useTask();
  const {
    currentVersion,
    checking,
    installing,
    result: updateResult,
    progress,
    error: updateError,
    loadVersion,
    checkUpdate,
    installAndRestart,
  } = useUpdateStore();

  const sections = ['关于与更新', '常规与备份', 'AI 助教', '外部 Agent 协作'] as const;
  const [section, select] = useState<(typeof sections)[number]>('关于与更新');
  const [path, setPath] = useState(''),
    [baseUrl, url] = useState(s.ai_base_url),
    [model, name] = useState(s.ai_model),
    [apiKey, key] = useState(''),
    [result, show] = useState('');

  useEffect(() => {
    void loadVersion();
  }, [loadVersion]);

  return (
    <Modal close={close} title="设置">
      <nav aria-label="设置分区" className="study-index">
        {sections.map((item) => (
          <B key={item} aria-pressed={section === item} onClick={() => select(item)}>
            {item}
          </B>
        ))}
      </nav>
      {section === '关于与更新' && (
        <section className="stack settings-page">
          <SettingsColophon version={currentVersion} />
          <h3 className="row">
            软件版本与更新
            <span className="pill">v{currentVersion}</span>
            {updateResult?.status === 'available' && updateResult.latest_version && (
              <span className="pill pill-accent">新版本 v{updateResult.latest_version}</span>
            )}
          </h3>
          <p>
            联网时可一键检查 GitHub 新版本、内置下载安装并自动重启；断网时不影响正常研读与备课。
          </p>
          <div className="row">
            <B
              icon={RefreshCw}
              kind="secondary"
              disabled={checking || installing}
              onClick={() => void checkUpdate(false)}
            >
              {checking ? '正在检查更新…' : '检查更新'}
            </B>
            {updateResult?.status === 'available' && (
              <B
                icon={Download}
                kind="primary"
                disabled={installing}
                onClick={() => void installAndRestart()}
              >
                {installing ? '正在更新，完成后自动重启…' : '立即更新并自动重启'}
              </B>
            )}
          </div>
          {updateResult && (
            <div className="wash stack" role="status">
              <strong>{updateResult.message}</strong>
              {updateResult.notes && <p className="prose quiet">{updateResult.notes}</p>}
              {installing && progress && (
                <div className="update-progress">
                  <div className="update-bar">
                    <div
                      className="update-bar-fill"
                      style={{
                        transform:
                          'scaleX(' +
                          (progress.percent ?? (progress.stage === 'installing' ? 100 : 18)) / 100 +
                          ')',
                      }}
                    />
                  </div>
                  <small className="quiet">
                    {progress.stage === 'installing'
                      ? '下载完成，正在安装并准备自动重启…'
                      : progress.total
                        ? `正在下载更新包：${formatBytes(progress.downloaded)} / ${formatBytes(progress.total)}（${progress.percent ?? 0}%）`
                        : `正在下载更新包：${formatBytes(progress.downloaded)}…`}
                  </small>
                </div>
              )}
            </div>
          )}
          {updateError && (
            <p className="ochre" role="alert">
              {updateError}
            </p>
          )}
          <section className="wash settings-shortcuts" aria-label="常用快捷键">
            <h3>常用快捷键</h3>
            <dl>
              {shortcuts.map(([keys, action]) => (
                <div key={keys}>
                  <dt><kbd>{keys}</kbd></dt>
                  <dd>{action}</dd>
                </div>
              ))}
            </dl>
          </section>
        </section>
      )}
      {section === '常规与备份' && (
        <section className="stack settings-page">
          <h3>数据与备份</h3>
          <p>本地已开启每日、每周 SQLite 自动热备。另存一份 ZIP，方便保存在其他设备上。</p>
          <B
            kind="primary"
            icon={Archive}
            disabled={busy || installing}
            onClick={() => run(async () => setPath(await callCommand('export_full_archive_zip')))}
          >
            一键备份我的全部学习资料（ZIP）
          </B>
          {path && (
            <div className="wash">
              备份已保存至 {path}
              <B
                icon={FolderOpen}
                onClick={() => run(() => callCommand('open_folder_in_explorer', { path }))}
              >
                打开所在文件夹
              </B>
            </div>
          )}
        </section>
      )}
      {section === '外部 Agent 协作' && <AgentPanel />}
      {section === 'AI 助教' && (
        <section className="stack settings-page">
          <h3 className="row">
            AI 助教
            <span className="pill pill-accent">{s.ai_key_configured ? '已配置' : '未配置'}</span>
          </h3>
          <p>
            不填写时全部研读、化译与备课功能均可 100%
            离线使用。仅在主动请求助教时将相应文字发往所填服务。
          </p>
          <label>
            接口地址
            <input
              className="input"
              value={baseUrl}
              placeholder="https://api.openai.com/v1"
              onChange={(e) => url(e.target.value)}
            />
          </label>
          <label>
            模型名
            <input className="input" value={model} onChange={(e) => name(e.target.value)} />
          </label>
          <label>
            API Key
            <input
              className="input"
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => key(e.target.value)}
            />
          </label>
          <p className="quiet">
            密钥仅在本次运行有效。更改地址后需重新填写。测试连接使用输入框内的密钥。
          </p>
          <div className="row">
            <B
              icon={Plug}
              kind="secondary"
              disabled={busy || installing}
              onClick={() =>
                run(async () => {
                  const r = await callCommand('test_ai_connection', {
                    baseUrl: baseUrl.trim(),
                    model: model.trim(),
                    apiKey: apiKey.trim(),
                  });
                  show(r.ok ? '连接成功' : r.message);
                })
              }
            >
              测试连接
            </B>
            <B
              icon={Save}
              kind="primary"
              disabled={busy || installing}
              onClick={() =>
                run(async () => {
                  await updateSettings({
                    ai_base_url: baseUrl.trim(),
                    ai_model: model.trim(),
                    ...(apiKey.trim() ? { ai_api_key: apiKey.trim() } : {}),
                  });
                  key('');
                  show('');
                  toast('配置已保存');
                })
              }
            >
              保存配置
            </B>
          </div>
          {result && <p role="status">{result}</p>}
        </section>
      )}
    </Modal>
  );
}
