import { useEffect, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight,
  Download, Search, Trash2 } from 'lucide-react';
import { api, downloadJson } from '../services/api';
import { formatDate, formatDuration, modeName } from '../services/format';
import type { DiagnosisRecord, RecordPage } from '../types';
import { StatusPill } from '../components/Primitives';
import { useI18n } from '../i18n';

export function HistoryPage({ onOpen, onCompare, onChange, refreshKey = 0, onImport, importing }: {
  onOpen: (record: DiagnosisRecord) => void; onCompare: (a: string, b: string) => void;
  onChange: () => void; refreshKey?: number; onImport?: () => void; importing?: boolean;
}) {
  const { language, t } = useI18n();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<RecordPage | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { const timer = setTimeout(() => { setQuery(search); setPage(0); }, 300); return () => clearTimeout(timer); }, [search]);
  useEffect(() => {
    let active = true;
    const params = { target: query, since: from ? new Date(`${from}T00:00:00`).toISOString() : undefined,
      until: to ? new Date(`${to}T23:59:59.999`).toISOString() : undefined, limit: 20, offset: page * 20 };
    api.history(params).then(data => { if (active) { setResult(data); setError(''); } })
      .catch(e => { if (active) { setResult(null); setError(e instanceof Error ? e.message : '历史记录加载失败'); } });
    return () => { active = false; };
  }, [query, from, to, page, revision, refreshKey]);
  function toggle(id: string) {
    setSelected(old => old.includes(id) ? old.filter(key => key !== id)
      : [...old.slice(-1), id]);
  }
  async function remove(record: DiagnosisRecord) {
    if (!window.confirm(t(`确定删除 ${record.target} 在 ${formatDate(record.created_at, language)} 的记录吗？此操作无法撤销。`,
      `Delete the record for ${record.target} from ${formatDate(record.created_at, language)}? This cannot be undone.`))) return;
    setBusy(true);
    try { await api.removeRecord(record.id); setSelected(s => s.filter(id => id !== record.id));
      setRevision(v => v + 1); onChange(); }
    catch (e) { setError(e instanceof Error ? e.message : t('删除失败', 'Could not delete the record.')); }
    finally { setBusy(false); }
  }
  async function exportAll() {
    try { downloadJson(await api.exportRecords(), 'netcase-records.json'); }
    catch (e) { setError(e instanceof Error ? e.message : t('导出失败', 'Could not export records.')); }
  }
  return <div className="interior-page history-page"><div className="interior-heading"><div>
    <h1>{t('历史记录', 'History')}</h1></div>
    <div className="heading-actions">
      {onImport && <button className="button secondary" onClick={onImport} disabled={importing}>
        {importing ? t('正在导入…', 'Importing…') : t('导入报告', 'Import report')}</button>}
      <button className="button secondary" onClick={() => void exportAll()} disabled={!result?.total || importing}><Download size={16} />{t('导出全部', 'Export all')}</button>
    </div></div>
    <section className="panel history-panel"><div className="history-filters"><label className="search-input"><Search size={16} />
      <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('按域名或地址筛选…', 'Filter by domain or address…')} aria-label={t('按域名或地址筛选历史', 'Filter history by domain or address')} /></label>
      <label className="date-input"><span>{t('从', 'From')}</span><input aria-label={t('起始日期', 'Start date')} type="date" value={from} onChange={e => { setFrom(e.target.value); setPage(0); }} /></label>
      <label className="date-input"><span>{t('到', 'To')}</span><input aria-label={t('结束日期', 'End date')} type="date" value={to} onChange={e => { setTo(e.target.value); setPage(0); }} /></label>
      {(from || to || search) && <button className="text-button" onClick={() => { setSearch(''); setFrom(''); setTo(''); setPage(0); }}>{t('清除筛选', 'Clear filters')}</button>}</div>
      <div className="history-title"><div><span>{result ? t(`共 ${result.total} 条`, result.total === 1 ? '1 record' : `${result.total} records`) : t('加载中…', 'Loading…')}</span></div>
        <span>{t('选择两条记录可对比', 'Select two records to compare')}</span></div>
      {language === 'en' && !!result?.items.length && <p className="form-hint">Original diagnostic evidence is shown in its recorded language.</p>}
      {error && <div className="history-error" role="alert">{error}<button className="text-button" onClick={() => setRevision(v => v + 1)}>{t('重试', 'Retry')}</button></div>}
      {result?.items.length ? <div className="table-scroll"><table className="history-table"><thead><tr>
        <th><span className="sr-only">{t('选择比较', 'Select to compare')}</span></th><th>{t('检测目标', 'Target')}</th><th>{t('诊断状态', 'Status')}</th><th>{t('模式 / 来源', 'Mode / source')}</th><th>{t('总耗时', 'Duration')}</th><th>{t('时间', 'Date')}</th><th><span className="sr-only">{t('操作', 'Actions')}</span></th>
      </tr></thead><tbody>{result.items.map(record => <tr key={record.id}><td><input type="checkbox" checked={selected.includes(record.id)} onChange={() => toggle(record.id)} aria-label={t(`选择比较 ${record.target} ${formatDate(record.created_at, language)}`, `Select ${record.target} ${formatDate(record.created_at, language)} to compare`)} /></td>
        <td><button className="history-target" onClick={() => onOpen(record)}>{record.target}<small>{record.summary}</small></button></td>
        <td><StatusPill status={record.status} /></td><td className="small muted">{modeName(record.mode, language)}<br />{record.source === 'imported' ? t('用户导入', 'Imported') : t('本机检测', 'Local diagnosis')}</td>
        <td className="mono small">{formatDuration(record.duration_ms)}</td><td className="small muted date-cell">{formatDate(record.created_at, language)}</td>
        <td><div className="row-actions"><button className="icon-button" aria-label={t(`查看 ${record.target}`, `Open ${record.target}`)} onClick={() => onOpen(record)}><ArrowRight size={16} /></button>
          <button className="icon-button" disabled={busy} aria-label={t(`删除 ${record.target}`, `Delete ${record.target}`)} onClick={() => void remove(record)}><Trash2 size={15} /></button></div></td>
      </tr>)}</tbody></table></div> : !error && <div className="history-empty"><h3>{result ? t('没有符合条件的记录', 'No matching records') : t('正在读取历史记录…', 'Loading history…')}</h3>
        {result && <p>{t('调整筛选条件，或先执行一次诊断。', 'Adjust the filters or run a diagnosis first.')}</p>}</div>}
      <div className="history-footer"><span>{t(`第 ${page + 1} 页`, `Page ${page + 1}`)}{result ? t(` · 共 ${Math.max(1, Math.ceil(result.total / 20))} 页`, ` of ${Math.max(1, Math.ceil(result.total / 20))}`) : ''}</span><div>
        <button className="icon-button" aria-label={t('上一页', 'Previous page')} disabled={page === 0} onClick={() => setPage(p => p - 1)}><ChevronLeft size={16} /></button>
        <button className="icon-button" aria-label={t('下一页', 'Next page')} disabled={!result || (page + 1) * 20 >= result.total} onClick={() => setPage(p => p + 1)}><ChevronRight size={16} /></button>
      </div></div></section>
    {selected.length > 0 && <div className="comparison-dock"><span>{t(`已选择 ${selected.length} / 2 条记录`, `${selected.length} / 2 records selected`)}</span>
      <button className="button primary" disabled={selected.length !== 2} onClick={() => onCompare(selected[0], selected[1])}>{t('比较差异', 'Compare')}<ArrowRight size={15} /></button>
      <button className="text-button" onClick={() => setSelected([])}>{t('取消', 'Cancel')}</button></div>}
  </div>;
}
