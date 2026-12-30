import { useState } from 'react';
import { Copy, Download } from 'lucide-react';
import type { DiagnosisRecord } from '../types';
import { api } from '../services/api';
import { formatDate, formatDuration, modeName } from '../services/format';
import { Dialog, StatusPill } from './Primitives';
import { useI18n } from '../i18n';

export function RecordDetail({ record, demo, onClose }: {
  record: DiagnosisRecord; demo: boolean; onClose: () => void;
}) {
  const { language, t } = useI18n();
  const [message, setMessage] = useState('');
  async function copy() {
    try {
      const safe = demo ? record : await api.redactedRecord(record.id);
      await navigator.clipboard.writeText(JSON.stringify(safe, null, 2));
      setMessage(t('已复制脱敏记录，请在分享前检查。', 'Redacted record copied. Review before sharing.'));
    }
    catch { setMessage(t('浏览器未授权剪贴板，请展开原始证据后手动复制。', 'Clipboard access is unavailable. Expand the raw evidence and copy it manually.')); }
  }
  return <Dialog title={record.target} onClose={onClose} wide>
    <div className="detail-meta"><StatusPill status={record.status} /><span>{formatDate(record.created_at, language)}</span>
      <span>{modeName(record.mode, language)}</span><span>{t('总耗时', 'Duration')} {formatDuration(record.duration_ms)}</span></div>
    {language === 'en' && <p className="form-hint">Original diagnostic evidence is shown in its recorded language.</p>}
    <p className="detail-summary">{record.summary}</p>
    <div className="info-note"><p>{demo ? t('这是界面示例，没有对目标发起过检测。', 'This is an interface example. No diagnosis was run against this target.')
      : record.source === 'imported' ? t('这份记录由用户导入，NetCase 未重新检测或独立验证。', 'This record was imported. NetCase has not rerun or independently verified it.')
        : t('此结果仅描述记录中的目标、时间和检测条件。', 'This result applies to the recorded target, time and test conditions.')}</p></div>
    <dl className="detail-properties"><div><dt>{t('环境与条件', 'Network and conditions')}</dt><dd>{record.environment}</dd></div>
      <div><dt>{t('规则版本', 'Rule version')}</dt><dd className="mono">{record.rule_version}</dd></div></dl>
    <div className="detail-modules">{record.modules.map(module => <div key={module.name}>
      <div><strong className="mono">{module.name.toUpperCase()}</strong><StatusPill status={module.status} />
        <span className="mono">{formatDuration(module.duration_ms)}</span></div><p>{module.detail || t('原记录未提供解释。', 'No explanation was provided in this record.')}</p>
      {module.error_type && <code>{module.error_type}</code>}
    </div>)}</div>
    {record.notes && <p className="record-note">{t('备注：', 'Notes: ')}{record.notes}</p>}
    <details className="raw-evidence"><summary>{t('原始技术证据', 'Original diagnostic evidence')}</summary>
      <pre>{JSON.stringify(record, null, 2)}</pre></details>
    <div className="dialog-actions"><span role="status" className="muted">{message}</span>
      <button className="button secondary" onClick={copy}><Copy size={15} />{t('复制', 'Copy')}</button>
      {!demo && <button className="button primary" onClick={() => void api.downloadReport(record.id, 'json').catch(e => setMessage(e.message))}>
        <Download size={15} />{t('导出记录', 'Export record')}</button>}</div>
  </Dialog>;
}
