import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, CircleX, Globe2, ListChecks, LoaderCircle, ScanLine, SlidersHorizontal, Zap } from 'lucide-react';
import { api } from '../services/api';
import { validateTarget } from '../services/format';
import type { DiagnosisInput, DiagnosisRecord, Draft, Job, ModuleName, Mode } from '../types';
import { ChoiceSelect } from '../components/ChoiceSelect';
import { useI18n } from '../i18n';

const MODULES: { key: ModuleName; zh: string; en: string; helpZh: string; helpEn: string }[] = [
  { key: 'dns', zh: 'DNS 解析', en: 'DNS lookup', helpZh: '检查域名能否找到对应的 IP 地址。', helpEn: 'Check whether the domain resolves to an IP address.' },
  { key: 'tcp', zh: 'TCP 连接', en: 'TCP connection', helpZh: '检查目标端口是否能够建立连接。', helpEn: 'Check whether a connection can be made to the target port.' },
  { key: 'tls', zh: 'HTTPS / TLS', en: 'HTTPS / TLS', helpZh: '检查加密连接与网站证书是否有效。', helpEn: 'Check the encrypted connection and website certificate.' },
  { key: 'http', zh: 'HTTP 请求', en: 'HTTP request', helpZh: '检查网站响应、状态码和重定向。', helpEn: 'Check the website response, status code and redirects.' },
  { key: 'ping', zh: 'Ping', en: 'Ping', helpZh: '测量响应时间与丢包。部分设备会屏蔽 Ping。', helpEn: 'Measure response time and packet loss. Some devices block Ping.' },
  { key: 'traceroute', zh: '路由追踪', en: 'Traceroute', helpZh: '查看数据经过的路由节点。部分节点可能不回应。', helpEn: 'Show the routers along the path. Some routers may not respond.' },
];

export function NewDiagnosisPage({ initialTarget, initialDraft, onComplete, onBack }: {
  initialTarget: string; initialDraft?: Draft;
  onComplete: (record: DiagnosisRecord) => void; onBack: () => void;
}) {
  const { t, language } = useI18n();
  const [target, setTarget] = useState(initialTarget);
  const [port, setPort] = useState(initialDraft?.port?.toString() ?? '');
  const [mode, setMode] = useState<Mode>(initialDraft?.mode ?? 'quick');
  const [selected, setSelected] = useState<ModuleName[]>(['dns', 'tcp', 'tls']);
  const [timeout, setTimeoutValue] = useState(3);
  const [resolver, setResolver] = useState<DiagnosisInput['resolver']>('system');
  const [comparison, setComparison] = useState<DiagnosisInput['compare_resolver']>(null);
  const [network, setNetwork] = useState('');
  const [local, setLocal] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'start' | 'draft' | null>(null);
  const [notice, setNotice] = useState('');
  const [expanded, setExpanded] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [pollFailed, setPollFailed] = useState(false);
  const [pollAttempt, setPollAttempt] = useState(0);
  const changed = useRef({ mode: false, modules: false, timeout: false });
  const locked = Boolean(busy || jobId);

  useEffect(() => {
    let active = true;
    api.settings().then(settings => {
      if (!active) return;
      if (!initialDraft && !changed.current.mode) setMode(settings.default_mode);
      if (!changed.current.modules) setSelected(settings.default_modules);
      if (!changed.current.timeout) setTimeoutValue(settings.timeout_seconds);
    }).catch(() => { /* Safe defaults keep the form usable if settings cannot load. */ });
    return () => { active = false; };
  }, [initialDraft]);

  useEffect(() => {
    if (!jobId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await api.job(jobId!);
        if (stopped) return;
        setJob(next);
        if (next.status === 'completed' && next.record_id) {
          const record = await api.record(next.record_id);
          if (!stopped) onComplete(record);
          return;
        }
        if (next.status === 'failed') {
          setError(next.error || (language === 'en' ? 'The diagnosis failed.' : '诊断任务失败'));
          return;
        }
      } catch (failure) {
        if (!stopped) {
          setError(failure instanceof Error ? failure.message : language === 'en' ? 'Could not read diagnosis progress.' : '无法读取诊断进度');
          setPollFailed(true);
        }
        return;
      }
      timer = setTimeout(poll, 700);
    }
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [jobId, onComplete, pollAttempt, language]);

  function validatedPort() {
    const number = port ? Number(port) : null;
    if (number !== null && (!Number.isInteger(number) || number < 1 || number > 65535)) {
      throw new Error(t('端口必须是 1–65535 之间的整数', 'Port must be a whole number between 1 and 65535.'));
    }
    return number;
  }

  async function start(event: FormEvent) {
    event.preventDefault();
    if (locked) return;
    setError('');
    setNotice('');
    try {
      const value = validateTarget(target, language);
      const number = validatedPort();
      if (mode === 'custom' && !selected.length) throw new Error(t('至少选择一个检测模块', 'Choose at least one check.'));
      changed.current = { mode: true, modules: true, timeout: true };
      setBusy('start');
      setPollFailed(false);
      const body: DiagnosisInput = { target: value, port: number, mode,
        ...(mode === 'custom' ? { modules: selected } : {}), timeout_seconds: timeout,
        resolver, compare_resolver: comparison === resolver ? null : comparison,
        network_label: network.trim(), allow_local: local };
      const created = await api.startDiagnosis(body);
      setJobId(created.id);
      setJob({ id: created.id, status: 'pending', current: null,
        modules: created.modules, results: [], record_id: null, error: null,
        created_at: new Date().toISOString() });
    } catch (failure) { setError(failure instanceof Error ? failure.message : t('无法开始诊断', 'Could not start the diagnosis.')); }
    finally { setBusy(null); }
  }

  function toggle(module: ModuleName) {
    changed.current.modules = true;
    setSelected(current => current.includes(module)
      ? current.filter(item => item !== module) : [...current, module]);
  }

  async function saveDraft() {
    setError('');
    setNotice('');
    try {
      const value = validateTarget(target, language);
      const number = validatedPort();
      setBusy('draft');
      await api.draft({ target: value, port: number, mode: mode === 'full' ? 'full' : 'quick' });
      setNotice(t('草稿已保存', 'Draft saved.'));
    } catch (failure) { setError(failure instanceof Error ? failure.message : t('草稿保存失败', 'Could not save the draft.')); }
    finally { setBusy(null); }
  }

  const resolverOptions = [
    { value: 'system', label: t('本机系统 DNS', 'System DNS'), description: t('使用当前网络的 DNS 设置，不主动向额外的解析服务发送域名。', 'Use your network’s DNS settings without contacting an additional resolver.') },
    { value: 'cloudflare', label: 'Cloudflare · 1.1.1.1', description: t('将域名发送给 Cloudflare。可用于排查当前网络的 DNS 问题。', 'Send the domain to Cloudflare to help investigate DNS issues on your network.') },
    { value: 'google', label: 'Google · 8.8.8.8', description: t('将域名发送给 Google。可用于排查当前网络的 DNS 问题。', 'Send the domain to Google to help investigate DNS issues on your network.') },
  ];

  const progressLabel: Record<string, string> = {
    pending: t('等待检测', 'Waiting'), running: t('正在检测', 'Running'),
    success: t('通过', 'Passed'), warning: t('需要关注', 'Needs attention'),
    failed: t('失败', 'Failed'), unsupported: t('未能检测', 'Unavailable'),
  };

  const ModeIcon = mode === 'quick' ? Zap : mode === 'full' ? ScanLine : ListChecks;
  const selectedOptions = [
    port && t(`端口 ${port}`, `Port ${port}`),
    resolver !== 'system' && resolverOptions.find(item => item.value === resolver)?.label,
    comparison && t(`对比 ${comparison === 'google' ? 'Google' : 'Cloudflare'}`, `Compare ${comparison === 'google' ? 'Google' : 'Cloudflare'}`),
    local && t('已允许本地目标', 'Local targets allowed'),
  ].filter(Boolean).join(' · ');

  return <div className="interior-page diagnosis-page">
    <div className="diagnosis-intro">
      <svg className="signal-mark" aria-hidden="true" viewBox="0 0 152 46" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 24h31m82 0h31" strokeDasharray=".1 6" opacity=".4" />
        <path d="M39 24h14q3 0 5-4l2-5q2-5 4 0l7 21q2 6 4 0l9-29q2-6 4 0l5 13q1.5 4 5 4h15" />
        <circle cx="38" cy="24" r="3.4" /><circle cx="114" cy="24" r="3.4" />
      </svg>
      <h1>{t('检查网络连接', 'Check your connection')}</h1>
      <label htmlFor="diagnosis-target">{t('输入域名、IP 或网址，查看连接在哪一步出问题。', 'Enter a domain, IP address or URL to see where the connection breaks.')}</label>
    </div>
    <form className="diagnostic-form" onSubmit={start}>
      <div className="form-body">
        <div className="diagnosis-box">
          <div className="target-entry">
            <Globe2 size={21} aria-hidden="true" />
            <input id="diagnosis-target" ref={input} required value={target} aria-label={t('域名、IP 或网址', 'Domain, IP address or URL')}
              onChange={event => { setTarget(event.target.value); setNotice(''); setError(''); }}
              placeholder={t('例如 example.com', 'e.g. example.com')}
              maxLength={2048} spellCheck={false} autoComplete="off" autoCapitalize="none" enterKeyHint="go" disabled={locked} autoFocus />
            {target && !locked && <button type="button" className="icon-button clear-target" aria-label={t('清空地址', 'Clear address')}
              onClick={() => { setTarget(''); setError(''); setNotice(''); input.current?.focus(); }}><CircleX size={17} /></button>}
          </div>
          <div className="diagnosis-controls">
            <ChoiceSelect label={t('检测模式', 'Check mode')} value={mode} disabled={locked} icon={<ModeIcon size={16} aria-hidden="true" />} describedBy="mode-hint"
              onChange={value => { changed.current.mode = true; setMode(value as Mode); }} options={[
                { value: 'quick', label: t('快速检查', 'Quick check'), description: t('检查域名解析、端口连接和 HTTPS 证书。适合先排查常见问题。', 'Check DNS, port connectivity and HTTPS certificates. A good place to start.') },
                { value: 'full', label: t('完整诊断', 'Full diagnosis'), description: t('运行所有适用检查，包括网页响应、Ping 和路由追踪，耗时较长。', 'Run all applicable checks, including HTTP, Ping and traceroute. Takes longer.') },
                { value: 'custom', label: t('自定义', 'Custom'), description: t('自行选择要运行的检查项目。', 'Choose exactly which checks to run.') },
              ]} />
            <button type="button" className="options-toggle" aria-expanded={expanded} aria-controls="advanced-options"
              onClick={() => setExpanded(open => !open)}>
              <SlidersHorizontal size={16} aria-hidden="true" /><span>{t('更多选项', 'More options')}</span>
            </button>
            <button className="button primary start-check" type="submit" disabled={locked}>
              {busy === 'start' ? t('正在开始…', 'Starting…') : job?.status === 'failed' ? t('检测失败', 'Check failed')
                : pollFailed ? t('进度中断', 'Update paused') : jobId ? t('正在诊断', 'Checking…') : t('开始诊断', 'Start check')}
              {locked && !pollFailed && job?.status !== 'failed'
                ? <LoaderCircle size={17} className="checking-icon" aria-hidden="true" />
                : <ArrowRight size={17} aria-hidden="true" />}
            </button>
          </div>
        </div>
        {!expanded && selectedOptions && <p className="active-options">{selectedOptions}</p>}
        <p className="mode-description" id="mode-hint">{mode === 'quick'
          ? t('先检查域名解析、端口连接与 HTTPS 证书。', 'Start with DNS, port connectivity and HTTPS certificates.')
          : mode === 'full'
            ? t('增加网页响应、Ping 与路由追踪，检测时间较长。', 'Add HTTP, Ping and traceroute checks. Takes longer.')
            : t('选择你想排查的项目，至少选一项。', 'Choose at least one check to run.')}</p>
        {mode === 'custom' && <fieldset className="custom-modules"><legend>{t('检测项目', 'Checks')}</legend>
          <div className="module-select">{MODULES.map(module => <div key={module.key}
            className={`module-choice${selected.includes(module.key) ? ' on' : ''}`}>
            <label><input type="checkbox" checked={selected.includes(module.key)} disabled={locked}
              onChange={() => toggle(module.key)} aria-labelledby={`label-${module.key}`} aria-describedby={`help-${module.key}`} />
              <span><strong id={`label-${module.key}`}>{t(module.zh, module.en)}</strong>
                <small className="module-description" id={`help-${module.key}`}>{t(module.helpZh, module.helpEn)}</small></span></label>
          </div>)}</div>
        </fieldset>}

        <div className="advanced-options" id="advanced-options" hidden={!expanded}>
          <div className="field-grid">
            <label className="field-label">{t('端口（可选）', 'Port (optional)')}
              <input className="plain-input" type="number" min={1} max={65535} step={1} value={port}
                aria-label={t('端口（可选）', 'Port (optional)')} aria-describedby="port-help" onInvalid={() => setExpanded(true)}
                onChange={event => setPort(event.target.value)} placeholder={t('自动选择', 'Automatic')} disabled={locked} />
              <small className="selection-help" id="port-help">{t('留空时按网址协议选择端口，例如 HTTPS 使用 443。', 'Leave blank to use the protocol’s port, such as 443 for HTTPS.')}</small>
            </label>
            <ChoiceSelect label={t('单步超时', 'Timeout per step')} value={String(timeout)} disabled={locked}
              onChange={value => { changed.current.timeout = true; setTimeoutValue(Number(value)); }}
              options={[1, 2, 3, 5, 8, 10].map(value => ({ value: String(value), label: t(`${value} 秒`, value === 1 ? '1 second' : `${value} seconds`),
                description: t('网络响应慢时，可适当延长等待时间。', 'Allow more time for each connection on slower networks.') }))} />
          </div>
          <div className="field-grid">
            <ChoiceSelect label={t('主 DNS 解析器', 'DNS resolver')} value={resolver} disabled={locked}
              onChange={value => {
                setResolver(value as DiagnosisInput['resolver']);
                if (comparison === value) setComparison(null);
              }} options={resolverOptions} />
            <ChoiceSelect label={t('对比 DNS', 'Compare DNS')} value={comparison ?? ''} disabled={locked}
              onChange={value => setComparison((value || null) as DiagnosisInput['compare_resolver'])} options={[
                { value: '', label: t('不对比', 'No comparison'), description: t('只使用主 DNS 解析器。', 'Use only the selected DNS resolver.') },
                ...resolverOptions.filter(option => option.value !== 'system' && option.value !== resolver),
              ]} />
          </div>
          <p className="resolver-description">{t('选择 Cloudflare 或 Google 时，目标域名会发送给该第三方。对比 DNS 可帮助判断解析结果是否一致。', 'Choosing Cloudflare or Google sends the target domain to that provider. Comparing DNS helps check whether the answers agree.')}</p>
          <label className="field-label">{t('网络备注（可选）', 'Network label (optional)')}
            <input className="plain-input" maxLength={60} value={network} disabled={locked}
              aria-label={t('网络备注（可选）', 'Network label (optional)')} aria-describedby="network-help"
              onChange={event => setNetwork(event.target.value)} placeholder={t('例如：家中 Wi-Fi', 'For example: Home Wi-Fi')} />
            <small className="selection-help" id="network-help">{t('给本次网络起个名称，方便之后对比不同网络的结果。', 'Name this network to make it easier to compare results later.')}</small>
          </label>
          <div className="local-choice">
            <label className="consent-row"><input type="checkbox" checked={local} disabled={locked}
              onChange={event => setLocal(event.target.checked)} aria-describedby="local-help" />
              <span>{t('允许检测本地网络目标', 'Allow local network targets')}</span></label>
            <small className="selection-help" id="local-help">{t('用于诊断你有权访问的路由器或局域网设备。默认禁止访问私网、回环和其他特殊地址。', 'For routers or LAN devices you are authorized to check. Private, loopback and other special addresses are blocked by default.')}</small>
          </div>
          <div className="form-secondary-actions">
            {mode !== 'custom' && <button type="button" className="text-button" disabled={locked} onClick={() => void saveDraft()}>{busy === 'draft' ? t('正在保存…', 'Saving…') : t('保存草稿', 'Save draft')}</button>}
            <button type="button" className="text-button muted" onClick={onBack}>{t('查看已保存的目标', 'View saved targets')}</button>
          </div>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {pollFailed && <button type="button" className="text-button" onClick={() => {
          setError(''); setPollFailed(false); setPollAttempt(value => value + 1);
        }}>{t('重试读取进度', 'Retry reading progress')}</button>}
        {notice && <p className="inline-notice" role="status">{notice}</p>}
        {job?.status === 'failed' && <button type="button" className="text-button" onClick={() => {
          setJobId(null); setJob(null); setError(''); setPollFailed(false);
        }}>{t('修改后重试', 'Edit and retry')}</button>}
      </div>
    </form>
    {job && <section className="progress-panel" aria-label={t('检测进度', 'Check progress')} aria-live="polite">
      <h2>{t('检测进度', 'Check progress')}</h2>
      <div className="progress-list">{MODULES.filter(module => job.modules[module.key]).map(module => {
        const state = job.modules[module.key] ?? 'pending';
        const result = job.results.find(item => item.name === module.key);
        return <div className={`progress-step ${state}`} key={module.key}>
          <div><strong>{t(module.zh, module.en)}</strong>{result?.detail && <small>{result.detail}</small>}</div>
          <span className={`progress-state ${state}`}>{progressLabel[state]}</span>
        </div>;
      })}</div>
    </section>}
  </div>;
}
