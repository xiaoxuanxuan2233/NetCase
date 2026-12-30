import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowLeftRight } from 'lucide-react';
import { api } from '../services/api';
import { formatDate, formatDuration } from '../services/format';
import type { Comparison } from '../types';
import { StatusPill } from '../components/Primitives';
import { useI18n } from '../i18n';

const conditionNames: Record<string, string> = { target: '目标', network_label: '网络标记',
  resolver: 'DNS 解析器', address_families: '地址族', port: '端口', modules: '检测项目', time: '检测时间' };
const englishConditionNames: Record<string, string> = { target: 'Target', network_label: 'Network label',
  resolver: 'DNS resolver', address_families: 'Address families', port: 'Port', modules: 'Tests', time: 'Time' };

export function ComparePage({ left, right, onBack }: { left: string; right: string; onBack: () => void }) {
  const { language, t } = useI18n();
  const names = language === 'en' ? englishConditionNames : conditionNames;
  const [data, setData] = useState<Comparison | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api.compare(left, right).then(v => { if (active) setData(v); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : '比较失败'); });
    return () => { active = false; };
  }, [left, right]);
  const differences = data && Object.entries(data.conditions_equal).filter(entry => !entry[1]);
  return <div className="interior-page compare-page"><div className="interior-heading"><div>
    <button className="text-button muted back-link" onClick={onBack}><ArrowLeft size={15} />{t('历史记录', 'History')}</button>
    <h1>{t('诊断对比', 'Compare diagnoses')}</h1></div></div>
    {error && <div className="history-error" role="alert">{error}</div>}
    {!data && !error && <section className="panel history-empty">{t('正在读取两次诊断记录…', 'Loading both records…')}</section>}
    {data && <><div className="compare-intro"><span>{data.caution}</span></div>
      {language === 'en' && <p className="form-hint">Original diagnostic evidence is shown in its recorded language.</p>}
      <div className="compare-headings">{([data.left, data.right] as const).map((record, i) => <section key={record.id} className="panel">
        <span className="small muted">{i ? t('第二条记录', 'Second record') : t('第一条记录', 'First record')}</span>
        <h2>{record.target}</h2><StatusPill status={record.status} />
        <p>{record.summary}</p><p className="small muted">{t('环境：', 'Network: ')}{record.environment}</p>
        <div>{formatDate(record.created_at, language)} · {formatDuration(record.duration_ms)}</div>
      </section>)}</div>
      <section className="panel condition-panel"><div className="panel-heading"><h2>{t('检测条件', 'Test conditions')}</h2></div>
        <div className="condition-tags">{Object.entries(data.conditions_equal).map(([key, equal]) => <span key={key} className={equal ? 'same' : 'different'}>
          {names[key] ?? key}<strong>{equal ? t('相同', 'Same') : t('不同', 'Different')}</strong></span>)}</div>
        {differences && differences.length > 0 && <p className="comparison-caution">{t(`${differences.map(([key]) => names[key] ?? key).join('、')}不同。请谨慎解释耗时与状态变化。`,
          `${differences.map(([key]) => names[key] ?? key).join(', ')} differ. These differences may affect timing and status.`)}</p>}</section>
      <section className="panel comparison-results"><div className="panel-heading"><h2>{t('共同检测模块的变化', 'Changes in shared tests')}</h2></div>
        {data.changes.length ? data.changes.map(row => <div className="compare-row" key={row.module}>
          <strong className="mono">{row.module.toUpperCase()}</strong><div><StatusPill status={row.before.status} /><p>{row.before.detail}</p></div>
          <ArrowLeftRight size={15} className="muted" /><div><StatusPill status={row.after.status} /><p>{row.after.detail}</p></div>
          <span className="mono compare-delta">{row.duration_delta_ms === null ? '—' : `${row.duration_delta_ms > 0 ? '+' : ''}${row.duration_delta_ms} ms`}</span>
        </div>) : <p className="legacy-message">{t('两次诊断没有共同检测的模块。', 'These records have no tests in common.')}</p>}
      </section></>}
  </div>;
}
