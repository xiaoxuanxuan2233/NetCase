import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronDown, Clipboard, Download } from 'lucide-react';
import { api } from '../services/api';
import { formatDate, formatDuration, modeName } from '../services/format';
import type { DiagnosisRecord } from '../types';
import { StatusPill } from '../components/Primitives';
import { useI18n } from '../i18n';

export function DiagnosisResultPage({ record: initial, onHistory, onEditTarget, onUpdated }: {
  record: DiagnosisRecord; onHistory: () => void; onEditTarget: () => void;
  onUpdated: (record: DiagnosisRecord) => void;
}) {
  const { language, t } = useI18n();
  const [notes, setNotes] = useState(initial.notes);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const record = initial;
  const source = record.source === 'imported';
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), 6500);
    return () => clearTimeout(timer);
  }, [message]);

  async function copy() {
    try {
      const safe = await api.redactedRecord(record.id);
      const lines = [safe.target, safe.summary, ...safe.modules.map(m => `${m.name.toUpperCase()}: ${m.detail}`)];
      if (safe.source === 'imported') lines.unshift(t('用户导入，未经重新检测', 'Imported, not re-tested'));
      await navigator.clipboard.writeText(lines.join('\n'));
      setMessage(t('已复制脱敏摘要，分享前请再次检查。', 'Redacted summary copied. Review before sharing.'));
    } catch { setMessage(t('暂时无法复制脱敏摘要，可下载报告。', 'Unable to copy the redacted summary. Try downloading a report.')); }
  }
  async function save() {
    setSaving(true);
    try { onUpdated(await api.saveNote(record.id, notes)); setMessage(t('备注已保存', 'Notes saved.')); }
    catch (e) { setMessage(e instanceof Error ? e.message : t('保存备注失败', 'Could not save notes.')); }
    finally { setSaving(false); }
  }
  async function download(format: 'markdown' | 'json' | 'html') {
    try { await api.downloadReport(record.id, format); setMessage(t('报告已下载，分享前请再次检查敏感内容', 'Report downloaded. Check for sensitive information before sharing.')); }
    catch (e) { setMessage(e instanceof Error ? e.message : t('报告导出失败', 'Could not export the report.')); }
  }
  return <div className="interior-page result-page"><div className="interior-heading"><div>
    <button className="text-button muted back-link" onClick={onEditTarget}><ArrowLeft size={15} />
      {source ? t('新建诊断', 'New diagnosis') : t('修改目标', 'Edit target')}</button>
    <h1>{t('诊断结果', 'Diagnosis result')}</h1></div>
    <button className="button secondary" onClick={onHistory}>{t('查看历史记录', 'View history')}</button></div>
    {source && <div className="import-warning">{t('这份记录由用户导入。NetCase 没有重新检测或独立验证内容。', 'This record was imported. NetCase has not rerun or independently verified it.')}</div>}
    {language === 'en' && <p className="form-hint">Original diagnostic evidence is shown in its recorded language.</p>}
    <section className={`result-hero panel ${record.status}`}><div className="result-hero-top">
      <StatusPill status={record.status} /><span>{record.target}</span></div>
      <h2 className="result-hero-title">{record.summary}</h2>
      <div className="result-meta"><span>{formatDate(record.created_at, language)} {t('（本地时间）', '(local time)')}</span>
        <span>{modeName(record.mode, language)}</span><span>{t('总耗时', 'Duration')} {formatDuration(record.duration_ms)}</span>
        <span>{t('规则版本', 'Rule version')} {record.rule_version}</span></div></section>
    <div className="result-columns"><div className="result-main">
      <section className="panel explanation-panel"><div className="panel-heading"><h2>{t('原因与建议', 'Findings and next steps')}</h2>
        {record.conclusions?.[0]?.title === record.summary && <span className="confidence">{record.conclusions[0].confidence}</span>}</div>
        {record.conclusions?.length ? <div className="conclusion-list">{record.conclusions.map((item, i) => <article key={i} className={`conclusion ${item.level}`}>
          {(i > 0 || item.title !== record.summary) && <div className="conclusion-top">
            <h3>{item.title}</h3><span className="confidence">{item.confidence}</span></div>}
          <div className="conclusion-detail">
            {item.next_steps.length > 0 && <div className="next-steps"><strong>{t('下一步建议', 'Next steps')}</strong><ul>{item.next_steps.map((part, j) => <li key={j}>{part}</li>)}</ul></div>}
            <div><strong>{t('检测依据', 'Evidence')}</strong><ul>{item.evidence.map((part, j) => <li key={j}>{part}</li>)}</ul></div>
            {item.possible_causes.length > 0 && <div><strong>{t('可能原因', 'Possible causes')}</strong><ul>{item.possible_causes.map((part, j) => <li key={j}>{part}</li>)}</ul></div>}
            {item.knowledge && <p className="knowledge">{item.knowledge}</p>}</div></article>)}</div>
          : <div className="legacy-message">{t('这份导入记录没有结构化分析结论。请查看各模块实际结果。', 'This record has no structured findings. Review the test results below.')}</div>}
      </section>
      <section className="panel modules-result"><div className="panel-heading"><h2>{t('检测详情', 'Test details')}</h2><span className="small muted">{t('点击展开证据', 'Expand to view evidence')}</span></div>
        <div className="module-results">{record.modules.map(module => <details key={module.name} className="module-result">
          <summary><div><strong className="mono">{module.name.toUpperCase()}</strong><small>{module.detail}</small></div>
            <StatusPill status={module.status} /><span className="mono timing">{formatDuration(module.duration_ms)}</span><ChevronDown size={16} /></summary>
          <div className="module-raw"><div><strong>{t('本次检测的证据', 'Original diagnostic evidence')}</strong>{module.error_type && <code>{module.error_type}</code>}</div>
            <pre>{JSON.stringify(module.evidence, null, 2)}</pre></div></details>)}</div>
      </section>
    </div><div className="result-side">
      <section className="panel report-panel"><div className="panel-heading"><h2><Download size={17} />{t('导出报告', 'Export report')}</h2></div>
        <div className="report-actions"><button onClick={() => void download('markdown')}>Markdown</button>
          <button onClick={() => void download('json')}>JSON</button>
          <button onClick={() => void download('html')}>HTML</button></div>
        <p className="form-hint">{t('报告会自动脱敏，分享前仍需检查敏感内容。', 'Reports are redacted automatically. Review them for sensitive information before sharing.')}</p>
        <button className="button secondary copy-button" onClick={() => void copy()}><Clipboard size={15} />{t('复制结果摘要', 'Copy summary')}</button></section>
      <section className="panel conditions-panel"><div className="panel-heading"><h2>{t('检测条件', 'Test conditions')}</h2></div>
        <dl><div><dt>{t('网络环境', 'Network')}</dt><dd>{record.environment}</dd></div>
          <div><dt>{t('DNS 解析器', 'DNS resolver')}</dt><dd>{String((record.context?.resolver as { resolver?: string } | undefined)?.resolver ?? t('未记录', 'Not recorded'))}</dd></div>
          <div><dt>{t('地址族', 'Address families')}</dt><dd>{Array.isArray(record.context?.address_families) ? record.context.address_families.join(' / ') : t('未记录', 'Not recorded')}</dd></div>
          <div><dt>{t('端口', 'Port')}</dt><dd>{String(record.context?.port ?? t('未记录', 'Not recorded'))}</dd></div></dl></section>
      <section className="panel notes-panel"><div className="panel-heading"><h2>{t('我的备注', 'My notes')}</h2></div><div className="notes-body">
        <textarea value={notes} disabled={saving} onChange={e => { setNotes(e.target.value); setMessage(''); }} maxLength={1000}
          aria-label={t('我的备注', 'My notes')} placeholder={t('记录网络环境、复现条件或异常…', 'Record the network, steps to reproduce or anything unusual…')} rows={4} />
        <button className="button secondary" disabled={saving || notes === record.notes} onClick={() => void save()}>
          {saving ? t('保存中…', 'Saving…') : t('保存备注', 'Save notes')}</button></div></section>
      <div className="result-limits"><p>{t('结论只适用于当时的目标和检测条件。更换 DNS、IPv4/IPv6 或网络后，结果可能不同。', 'Findings apply to the recorded target and conditions. Results may change with a different DNS resolver, IP version or network.')}</p></div>
    </div></div>
    {message && <div className="toast" role="status">{message}<button className="text-button" onClick={() => setMessage('')}>{t('关闭', 'Dismiss')}</button></div>}
  </div>;
}
