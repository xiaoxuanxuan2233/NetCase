import { useEffect, useState } from 'react';
import { Download, Save, Trash2 } from 'lucide-react';
import { api, downloadJson, isPreview } from '../services/api';
import type { ModuleName, Settings } from '../types';
import { useI18n } from '../i18n';
import { ChoiceSelect } from '../components/ChoiceSelect';

const modules: { key: ModuleName; label: string; zh: string; en: string }[] = [
  { key: 'dns', label: 'DNS', zh: '查找域名对应的 IP 地址。', en: 'Find the IP addresses for a domain.' },
  { key: 'tcp', label: 'TCP', zh: '检查是否能连接到目标端口。', en: 'Check whether the target port accepts a connection.' },
  { key: 'tls', label: 'TLS', zh: '检查加密连接与服务器证书。', en: 'Check the encrypted connection and server certificate.' },
  { key: 'http', label: 'HTTP', zh: '检查网站是否响应，以及返回的状态码。', en: 'Check the website response and HTTP status code.' },
  { key: 'ping', label: 'Ping', zh: '测量响应时间与丢包；部分网络会屏蔽 Ping。', en: 'Measure response time and packet loss. Some networks block Ping.' },
  { key: 'traceroute', label: 'Traceroute', zh: '查看数据经过的路由；部分节点可能不响应。', en: 'Show the route to the target. Some hops may not respond.' },
];

export function SettingsPage({ platform, onTheme, onCleared }: {
  platform: string; onTheme: (value: Settings['theme']) => void; onCleared: () => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState<Settings | null>(null);
  const [savedValue, setSavedValue] = useState<Settings | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api.settings().then(v => { if (active) { setValue(v); setSavedValue(v); } })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : '无法读取设置'); });
    return () => { active = false; };
  }, []);

  const dirty = value !== null && savedValue !== null && (value.theme !== savedValue.theme
    || value.timeout_seconds !== savedValue.timeout_seconds || value.default_mode !== savedValue.default_mode
    || value.default_modules.length !== savedValue.default_modules.length
    || value.default_modules.some(module => !savedValue.default_modules.includes(module)));
  function update(partial: Partial<Settings>) {
    if (busy) return;
    setValue(current => current ? { ...current, ...partial } : current);
    setNotice('');
  }
  async function save() {
    if (!value || busy || !dirty) return;
    setBusy(true); setError(''); setNotice('');
    try { const saved = await api.saveSettings(value); setValue(saved); setSavedValue(saved); onTheme(saved.theme); setNotice(t('设置已保存，并会用于下一次诊断', 'Settings saved. They will apply to the next diagnosis.')); }
    catch (e) { setError(e instanceof Error ? e.message : t('保存失败', 'Could not save settings.')); }
    finally { setBusy(false); }
  }
  async function exportAll() {
    try { downloadJson(await api.exportRecords(), 'netcase-records.json'); setNotice(t('记录已导出，请检查文件内容后再分享', 'Records exported. Review the file before sharing.')); }
    catch (e) { setError(e instanceof Error ? e.message : t('导出失败', 'Could not export records.')); }
  }
  async function clear() {
    if (!window.confirm(t('确定清空所有诊断历史吗？此操作无法撤销。建议先导出备份。', 'Clear all diagnostic history? This cannot be undone. Export a backup first.'))) return;
    setBusy(true); setError('');
    try { await api.clearRecords(); setNotice(t('所有诊断历史已清空', 'Diagnostic history cleared.')); onCleared(); }
    catch (e) { setError(e instanceof Error ? e.message : t('清理失败', 'Could not clear history.')); }
    finally { setBusy(false); }
  }
  const storage = platform === 'Windows' ? '%LOCALAPPDATA%\\NetCase\\netcase.db'
    : '~/.local/share/netcase/netcase.db';

  return <div className="interior-page settings-page"><div className="interior-heading"><div>
    <h1>{t('设置', 'Settings')}</h1></div>
    <button className="button primary" disabled={!value || busy || !dirty} onClick={() => void save()}><Save size={16} />{busy ? t('保存中…', 'Saving…') : t('保存设置', 'Save settings')}</button></div>
    {dirty && <p className="form-hint" role="status">{t('有未保存的更改', 'You have unsaved changes.')}</p>}
    {error && <p className="inline-notice error" role="alert">{error}</p>}
    {notice && <p className="inline-notice" role="status">{notice}</p>}
    {!value && !error && <div className="panel settings-loading">{t('正在读取设置…', 'Loading settings…')}</div>}
    {value && <div className="settings-columns"><div className="settings-main">
      <section className="panel settings-section"><div className="panel-heading"><h2>{t('外观', 'Appearance')}</h2></div>
        <div className="settings-body"><ChoiceSelect id="settings-theme" label={t('主题', 'Theme')} value={value.theme} disabled={busy}
          onChange={theme => update({ theme: theme as Settings['theme'] })} options={[
            { value: 'system', label: t('跟随系统', 'System'), description: t('使用设备的浅色或深色主题，保存后生效。', 'Use your device theme. Applied when you save.') },
            { value: 'light', label: t('浅色', 'Light'), description: t('使用白色背景，保存后生效。', 'Use a light background. Applied when you save.') },
            { value: 'dark', label: t('深色', 'Dark'), description: t('使用深色背景，保存后生效。', 'Use a dark background. Applied when you save.') },
          ]} /></div></section>
      <section className="panel settings-section"><div className="panel-heading"><h2>{t('诊断默认值', 'Diagnosis defaults')}</h2></div>
        <div className="settings-body">
          <ChoiceSelect id="settings-timeout" label={t('单步超时时间', 'Timeout per test')} value={String(value.timeout_seconds)} disabled={busy}
            onChange={seconds => update({ timeout_seconds: Number(seconds) })} options={[1, 2, 3, 5, 8, 10].map(seconds => ({
              value: String(seconds), label: t(`${seconds} 秒`, `${seconds} seconds`),
              description: t(`每个检测步骤最多等待 ${seconds} 秒；较慢的网络可适当增加。`, `Wait up to ${seconds} seconds per test. Increase this for slower networks.`),
            }))} />
          <ChoiceSelect id="settings-mode" label={t('默认模式', 'Default mode')} value={value.default_mode} disabled={busy}
            onChange={mode => update({ default_mode: mode as Settings['default_mode'] })} options={[
              { value: 'quick', label: t('快速检查', 'Quick check'), description: t('检测 DNS、TCP 和适用的 TLS，适合先判断能否连接。', 'Check DNS, TCP and TLS where applicable. A good starting point.') },
              { value: 'full', label: t('完整诊断', 'Full diagnosis'), description: t('执行全部适用检测，包括 HTTP、Ping 和路由追踪，耗时较长。', 'Run all applicable tests, including HTTP, Ping and Traceroute. Takes longer.') },
              { value: 'custom', label: t('自定义', 'Custom'), description: t('按下方所选模块检测；连接检查可能自动执行 DNS。', 'Use the tests selected below. Connection checks may also run DNS.') },
            ]} />
          <details className="module-picker"><summary>{t('自定义模式默认模块', 'Default custom tests')}
            <span className="small muted">{value.default_modules.map(name => name.toUpperCase()).join(' / ')}</span></summary>
            <div className="setting-modules">{modules.map(({ key, label, zh, en }) => <label key={key}>
              <input type="checkbox" checked={value.default_modules.includes(key)} aria-label={label} disabled={busy}
                onChange={() => { const next = value.default_modules.includes(key)
                  ? value.default_modules.filter(name => name !== key) : [...value.default_modules, key];
                  if (next.length) { update({ default_modules: next }); setError(''); }
                  else setError(t('请至少保留一个检测模块', 'Keep at least one test selected.')); }} />
              <span><strong>{label}</strong><small>{t(zh, en)}</small></span></label>)}</div>
            <p className="form-hint">{t('至少选择一项。连接检查可能自动执行 DNS。', 'Select at least one test. Connection checks may also run DNS.')}</p>
          </details>
        </div></section>
      <section className="panel settings-section danger-section"><div className="panel-heading"><h2>{t('本地数据', 'Local data')}</h2></div>
        <div className="settings-body"><div className="data-actions"><button className="button secondary" disabled={isPreview || busy} onClick={() => void exportAll()}><Download size={16} />{t('导出全部记录（脱敏 JSON）', 'Export all records (redacted JSON)')}</button>
            <button className="button danger" disabled={isPreview || busy} onClick={() => void clear()}><Trash2 size={16} />{t('清空历史记录', 'Clear history')}</button></div>
          <p className="form-hint">{t('导出会过滤常见敏感内容，分享前仍需检查。清空操作不可撤销。', 'Exports filter common sensitive information. Review before sharing. Clearing history cannot be undone.')}</p>
          <details className="storage-details"><summary>{t('数据保存位置', 'Data location')}</summary>
            <p>{t('检测记录、收藏与草稿保存在当前设备。', 'Records, favorites and drafts stay on this device.')}</p>
            <div className="storage-location"><strong>{t('默认数据库位置', 'Default database location')}</strong><code>{isPreview ? t('浏览器 localStorage（仅独立预览）', 'Browser localStorage (standalone preview only)') : storage}</code></div>
            <p>{t('可通过环境变量 NETCASE_DATA_DIR 指定目录；macOS 和 Linux 也支持 XDG_DATA_HOME。主题和语言在浏览器中另存一份。', 'Set NETCASE_DATA_DIR to change the directory. macOS and Linux also support XDG_DATA_HOME. Theme and language preferences are also stored in the browser.')}</p>
          </details>
        </div></section></div>
    </div>}
  </div>;
}
