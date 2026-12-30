import { useState, type FormEvent } from 'react';
import { BookmarkPlus, Save } from 'lucide-react';
import { api } from '../services/api';
import { validateTarget } from '../services/format';
import { Dialog } from './Primitives';
import { ChoiceSelect } from './ChoiceSelect';
import { useI18n } from '../i18n';

export function TargetForm({ kind, initial, onClose, onSaved }: {
  kind: 'favorite' | 'draft'; initial: string; onClose: () => void; onSaved: () => void;
}) {
  const { language, t } = useI18n();
  const [target, setTarget] = useState(initial);
  const [label, setLabel] = useState('');
  const [port, setPort] = useState('');
  const [mode, setMode] = useState<'quick' | 'full'>('quick');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const favorite = kind === 'favorite';
  async function submit(e: FormEvent) {
    e.preventDefault(); setError('');
    try {
      const valid = validateTarget(target, language);
      const number = port ? Number(port) : null;
      if (number !== null && (!Number.isInteger(number) || number < 1 || number > 65535)) {
        throw new Error(t('请输入 1–65535 之间的单个端口', 'Enter a single port from 1 to 65535.'));
      }
      setBusy(true);
      if (favorite) await api.favorite(valid, label.trim());
      else await api.draft({ target: valid, port: number, mode });
      onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : t('保存失败，请重试', 'Could not save. Try again.')); }
    finally { setBusy(false); }
  }
  return <Dialog title={favorite ? t('添加常用目标', 'Add favorite') : t('保存检测草稿', 'Save diagnosis draft')} onClose={onClose}>
    <form onSubmit={submit} className="target-form">
      <label>{t('域名、IP 或 URL', 'Domain, IP address or URL')}<input autoFocus value={target} onChange={e => setTarget(e.target.value)}
        placeholder={t('例如 example.com 或 https://example.com', 'e.g. example.com or https://example.com')} required maxLength={2048}
        autoComplete="off" spellCheck={false} /></label>
      {favorite ? <label>{t('显示名称', 'Display name')} <span className="muted">{t('可选', 'optional')}</span><input value={label}
        onChange={e => setLabel(e.target.value)} placeholder={t('例如：我的个人网站', 'e.g. My website')} maxLength={60} /></label>
        : <>
          <label>{t('TCP 端口', 'TCP port')} <span className="muted">{t('可选', 'optional')}</span><input type="number" value={port}
            onChange={e => setPort(e.target.value)} min={1} max={65535} step={1} placeholder={t('按 URL 协议自动选择', 'Automatic from URL scheme')} /></label>
          <ChoiceSelect label={t('检测模式', 'Test mode')} value={mode} onChange={next => setMode(next as 'quick' | 'full')}
            options={[
              { value: 'quick', label: t('快速检查', 'Quick check'), description: t('检测 DNS、TCP 和适用的 TLS，适合先判断能否连接。', 'Check DNS, TCP and TLS where applicable. A good starting point.') },
              { value: 'full', label: t('完整诊断', 'Full diagnosis'), description: t('执行全部适用检测，包含 HTTP、Ping 和路由追踪，耗时较长。', 'Run all applicable tests, including HTTP, Ping and Traceroute. Takes longer.') },
            ]} />
        </>}
      <p className="form-hint">{t('保存不会开始检测。', 'Saving does not start a diagnosis.')}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button className="button secondary" type="button" onClick={onClose}>{t('取消', 'Cancel')}</button>
        <button className="button primary" disabled={busy} type="submit">
          {favorite ? <BookmarkPlus size={16} /> : <Save size={16} />}
          {busy ? t('正在保存…', 'Saving…') : favorite ? t('保存目标', 'Save favorite') : t('保存检测草稿', 'Save draft')}
        </button></div>
    </form>
  </Dialog>;
}
