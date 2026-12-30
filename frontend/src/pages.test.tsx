import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { NewDiagnosisPage } from './pages/NewDiagnosisPage';
import { HistoryPage } from './pages/HistoryPage';
import { DiagnosisResultPage } from './pages/DiagnosisResultPage';
import { SettingsPage } from './pages/SettingsPage';
import { ComparePage } from './pages/ComparePage';
import { api } from './services/api';
import { emptyDashboard } from './services/example';
import { validateTarget } from './services/format';
import type { DiagnosisRecord, Job, Settings } from './types';
import { LanguageProvider } from './i18n';

beforeEach(() => { localStorage.clear(); window.history.replaceState(null, '', window.location.pathname); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); window.history.replaceState(null, '', window.location.pathname); });

async function choose(label: RegExp, option: string) {
  await userEvent.click(screen.getByRole('button', { name: label }));
  await userEvent.click(screen.getByRole('option', { name: option }));
}

async function showMoreOptions() {
  const button = screen.getByRole('button', { name: '更多选项' });
  if (button.getAttribute('aria-expanded') === 'false') await userEvent.click(button);
}

const settings: Settings = { theme: 'light', timeout_seconds: 3, default_mode: 'quick',
  default_modules: ['dns', 'tcp', 'tls'] };
const record: DiagnosisRecord = {
  id: 'test-1', created_at: new Date().toISOString(), target: 'example.com', mode: 'quick',
  status: 'success', duration_ms: 122, summary: '本次已选检测项目均通过。',
  environment: '家庭 Wi-Fi', notes: '', rule_version: 'rules-1', source: 'runtime',
  modules: [{ name: 'dns', status: 'success', duration_ms: 11, detail: '获得 A 记录。',
    evidence: { A: ['93.184.215.14'] }, error_type: null }],
  conclusions: [{ title: '本次检查已通过。', confidence: '确认', level: 'success',
    evidence: ['DNS：获得 A 记录。'], possible_causes: [], next_steps: ['如仍不可用，请检查浏览器。'],
    knowledge: '一次成功只证明这次检测。' }], context: { address_families: ['IPv4'], port: 443 },
};

describe('validation', () => {
  it('rejects credentials, shell-shaped input and invalid schemes', () => {
    expect(() => validateTarget('https://user:password@example.com')).toThrow();
    expect(() => validateTarget('example.com -c 100')).toThrow();
    expect(() => validateTarget('file:///etc/passwd')).toThrow();
    expect(validateTarget('example.com')).toBe('example.com');
    expect(validateTarget('2001:0db8:0000:0000:0000:0000:0000:0001')).toContain('0db8');
    expect(validateTarget('::ffff:192.0.2.1')).toBe('::ffff:192.0.2.1');
    expect(validateTarget('example.com:8443')).toBe('example.com:8443');
  });
});

describe('app shell', () => {
  it('skips to content without changing the current route', async () => {
    vi.spyOn(api, 'dashboard').mockResolvedValue(emptyDashboard(7));
    vi.spyOn(api, 'health').mockResolvedValue({ version: '0.1.0', platform: 'Windows', engine_available: true });
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: '收藏与草稿' }));
    await screen.findByText('还没有保存的草稿。');
    await userEvent.click(screen.getByRole('link', { name: '跳转到主要内容' }));
    expect(window.location.hash).toBe('#/saved');
    expect(screen.getByRole('main')).toHaveFocus();
    expect(screen.getByRole('heading', { name: '收藏与草稿' })).toBeInTheDocument();
  });

  it('moves keyboard focus into navigation and restores it on Escape', async () => {
    vi.spyOn(api, 'dashboard').mockResolvedValue(emptyDashboard(7));
    vi.spyOn(api, 'health').mockResolvedValue({ version: '0.1.0', platform: 'Windows', engine_available: true });
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    render(<App />);
    const toggle = screen.getByRole('button', { name: '打开导航' });
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: '新建诊断' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
  });

  it('opens directly to a usable form and shows real empty saved items without fabricated statistics', async () => {
    vi.spyOn(api, 'dashboard').mockResolvedValue(emptyDashboard(7));
    vi.spyOn(api, 'health').mockResolvedValue({ version: '0.1.0', platform: 'Windows', engine_available: true });
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    render(<App />);
    expect(screen.getByRole('textbox', { name: '域名、IP 或网址' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '开始诊断' })).toBeEnabled();
    expect(screen.getByRole('heading', { name: '检查网络连接' })).toBeInTheDocument();
    expect(screen.queryByText(/工作空间|Workspace|成功率|%/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '收藏与草稿' }));
    await screen.findByText('还没有收藏的地址。');
    expect(screen.getByText('还没有保存的草稿。')).toBeInTheDocument();
  });

  it('separates a service failure from an empty history', async () => {
    vi.spyOn(api, 'dashboard').mockRejectedValue(new Error('本地服务暂时不可用'));
    vi.spyOn(api, 'health').mockResolvedValue({ version: '0.1.0', platform: 'Windows', engine_available: true });
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('本地服务未连接：本地服务暂时不可用');
    expect(screen.getByRole('textbox', { name: '域名、IP 或网址' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: '收藏与草稿' }));
    expect(screen.queryByText('还没有收藏的地址。')).not.toBeInTheDocument();
  });

  it('keeps the language switch in the header, preserves form input and remembers the chosen language', async () => {
    const saveLanguage = vi.spyOn(api, 'saveLanguage').mockResolvedValue();
    vi.spyOn(api, 'dashboard').mockResolvedValue(emptyDashboard(7));
    vi.spyOn(api, 'health').mockResolvedValue({ version: '0.1.0', platform: 'Windows', engine_available: true });
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    const mounted = render(<App />);
    await userEvent.type(screen.getByRole('textbox', { name: '域名、IP 或网址' }), 'example.com');
    await choose(/检测模式/, '完整诊断');
    await showMoreOptions();
    await userEvent.type(screen.getByRole('spinbutton', { name: /端口/ }), '8443');
    await userEvent.selectOptions(within(screen.getByRole('banner')).getByRole('combobox', { name: '语言 / Language' }), 'en');
    expect(screen.getByRole('textbox', { name: 'Domain, IP address or URL' })).toHaveValue('example.com');
    expect(screen.getByRole('spinbutton', { name: /Port/ })).toHaveValue(8443);
    expect(screen.getByRole('button', { name: 'Check mode Full diagnosis' })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
    expect(localStorage.getItem('netcase.language')).toBe('en');
    expect(saveLanguage).toHaveBeenCalledExactlyOnceWith('en');
    mounted.unmount();
    localStorage.clear();
    vi.mocked(api.settings).mockResolvedValue({ ...settings, language: 'en' });
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Start check' })).toBeEnabled();
    expect(screen.getByRole('combobox', { name: '语言 / Language' })).toHaveValue('en');
  });

  it('keeps a manual language switch when an old preference arrives late', async () => {
    vi.spyOn(api, 'dashboard').mockResolvedValue(emptyDashboard(7));
    vi.spyOn(api, 'health').mockResolvedValue({ version: '0.1.0', platform: 'Windows', engine_available: true });
    let resolve!: (s: Settings) => void;
    vi.spyOn(api, 'settings').mockReturnValue(new Promise<Settings>(done => { resolve = done; }));
    vi.spyOn(api, 'saveLanguage').mockResolvedValue();
    render(<App />);
    await userEvent.selectOptions(screen.getByRole('combobox'), 'en');
    await act(async () => { resolve({ ...settings, language: 'zh-CN' }); });
    expect(screen.getByRole('button', { name: 'Start check' })).toBeEnabled();
  });
});

describe('diagnosis flow', () => {
  it('clears and refocuses only the target, preserving the chosen mode and port', async () => {
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    const start = vi.spyOn(api, 'startDiagnosis');
    render(<NewDiagnosisPage initialTarget="example.com" onComplete={vi.fn()} onBack={vi.fn()} />);
    await choose(/检测模式/, '完整诊断');
    await showMoreOptions();
    await userEvent.type(screen.getByRole('spinbutton', { name: /端口/ }), '8443');
    await userEvent.click(screen.getByRole('button', { name: '更多选项' }));
    await userEvent.click(screen.getByRole('button', { name: '清空地址' }));
    const target = screen.getByRole('textbox', { name: '域名、IP 或网址' });
    expect(target).toHaveFocus();
    expect(target).toHaveValue('');
    expect(screen.getByRole('button', { name: '检测模式 完整诊断' })).toHaveAccessibleDescription(/网页响应/);
    expect(screen.getByText('端口 8443')).toBeVisible();
    expect(start).not.toHaveBeenCalled();
  });

  it('clears a redundant comparison and makes non-default access visible when collapsed', async () => {
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    render(<NewDiagnosisPage initialTarget="example.com" onComplete={vi.fn()} onBack={vi.fn()} />);
    await showMoreOptions();
    await choose(/对比 DNS/, 'Google · 8.8.8.8');
    await choose(/主 DNS 解析器/, 'Google · 8.8.8.8');
    expect(screen.getByRole('button', { name: '对比 DNS 不对比' })).toBeVisible();
    await userEvent.click(screen.getByRole('checkbox', { name: '允许检测本地网络目标' }));
    await userEvent.click(screen.getByText('更多选项'));
    expect(screen.getByText(/Google · 8.8.8.8 · 已允许本地目标/)).toBeVisible();
  });
  it('keeps every custom check explanation visible while choosing or changing checks', async () => {
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    render(<NewDiagnosisPage initialTarget="" onComplete={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByText('先检查域名解析、端口连接与 HTTPS 证书。')).toBeVisible();
    expect(screen.queryByText('检查域名能否找到对应的 IP 地址。')).not.toBeInTheDocument();
    await choose(/检测模式/, '自定义');
    const dns = screen.getByRole('checkbox', { name: 'DNS 解析' });
    expect(dns).toBeChecked();
    expect(dns).toHaveAccessibleDescription('检查域名能否找到对应的 IP 地址。');
    expect(screen.getByText('检查域名能否找到对应的 IP 地址。')).toBeVisible();
    expect(screen.getByText('测量响应时间与丢包。部分设备会屏蔽 Ping。')).toBeVisible();
    await userEvent.click(dns);
    expect(dns).not.toBeChecked();
    expect(screen.getByText('检查域名能否找到对应的 IP 地址。')).toBeVisible();
    await choose(/检测模式/, '快速检查');
    expect(screen.queryByText('检查域名能否找到对应的 IP 地址。')).not.toBeInTheDocument();
  });

  it('explains public DNS and local access and retains custom configuration across modes and collapsed options', async () => {
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    const start = vi.spyOn(api, 'startDiagnosis').mockRejectedValue(new Error('测试停止'));
    render(<NewDiagnosisPage initialTarget="example.com" onComplete={vi.fn()} onBack={vi.fn()} />);
    await choose(/检测模式/, '自定义');
    await userEvent.click(screen.getByRole('checkbox', { name: 'DNS 解析' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'HTTP 请求' }));
    await showMoreOptions();
    const privacy = '选择 Cloudflare 或 Google 时，目标域名会发送给该第三方。对比 DNS 可帮助判断解析结果是否一致。';
    expect(screen.getByText(privacy)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /主 DNS 解析器/ }));
    expect(screen.getByRole('option', { name: 'Cloudflare · 1.1.1.1' })).toHaveAccessibleDescription(/将域名发送给 Cloudflare/);
    await userEvent.click(screen.getByRole('option', { name: 'Cloudflare · 1.1.1.1' }));
    expect(screen.getByText(privacy)).toBeVisible();
    await choose(/对比 DNS/, 'Google · 8.8.8.8');
    await userEvent.type(screen.getByRole('spinbutton', { name: /端口/ }), '8443');
    await choose(/单步超时/, '5 秒');
    await userEvent.type(screen.getByRole('textbox', { name: /网络备注/ }), '家中 Wi-Fi');
    const local = screen.getByRole('checkbox', { name: '允许检测本地网络目标' });
    expect(local).not.toBeChecked();
    expect(local).toHaveAccessibleDescription(/你有权访问的路由器或局域网设备/);
    await userEvent.click(local);
    expect(screen.getByText(/用于诊断你有权访问的路由器或局域网设备/)).toBeVisible();
    await userEvent.click(screen.getByText('更多选项'));
    await choose(/检测模式/, '完整诊断');
    expect(screen.getByText('增加网页响应、Ping 与路由追踪，检测时间较长。')).toBeVisible();
    await choose(/检测模式/, '自定义');
    expect(screen.getByRole('checkbox', { name: 'DNS 解析' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'HTTP 请求' })).toBeChecked();
    await showMoreOptions();
    expect(screen.getByRole('spinbutton', { name: /端口/ })).toHaveValue(8443);
    expect(screen.getByRole('textbox', { name: /网络备注/ })).toHaveValue('家中 Wi-Fi');
    expect(local).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: '开始诊断' }));
    await waitFor(() => expect(start).toHaveBeenCalledWith({ target: 'example.com', port: 8443,
      mode: 'custom', modules: ['tcp', 'tls', 'http'], timeout_seconds: 5, resolver: 'cloudflare',
      compare_resolver: 'google', network_label: '家中 Wi-Fi', allow_local: true }));
  });

  it('refreshes saved drafts on return and resumes all draft parameters', async () => {
    let saved = false;
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    vi.spyOn(api, 'health').mockResolvedValue({ version: '0.1.0', platform: 'Windows', engine_available: true });
    vi.spyOn(api, 'dashboard').mockImplementation(async () => ({ ...emptyDashboard(7),
      drafts: saved ? [{ id: 'draft-1', target: 'example.com', port: 8443, mode: 'full', created_at: record.created_at }] : [] }));
    vi.spyOn(api, 'draft').mockImplementation(async () => { saved = true; });
    render(<App />);
    await userEvent.type(screen.getByRole('textbox', { name: '域名、IP 或网址' }), 'example.com');
    await showMoreOptions();
    await userEvent.type(screen.getByRole('spinbutton', { name: /端口/ }), '8443');
    await choose(/检测模式/, '完整诊断');
    await userEvent.click(screen.getByRole('button', { name: '保存草稿' }));
    await screen.findByText('草稿已保存');
    await userEvent.click(screen.getByRole('button', { name: '查看已保存的目标' }));
    await screen.findByText('example.com');
    await userEvent.click(screen.getByRole('button', { name: '继续' }));
    await showMoreOptions();
    expect(screen.getByRole('spinbutton', { name: /端口/ })).toHaveValue(8443);
    expect(screen.getByRole('button', { name: '检测模式 完整诊断' })).toBeInTheDocument();
  });

  it('resumes the saved draft port and mode after defaults load', async () => {
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    const start = vi.spyOn(api, 'startDiagnosis').mockRejectedValue(new Error('测试停止'));
    render(<NewDiagnosisPage initialTarget="example.com" initialDraft={{ id: 'draft-1',
      target: 'example.com', port: 8443, mode: 'full', created_at: record.created_at }}
      onComplete={vi.fn()} onBack={vi.fn()} />);
    await showMoreOptions();
    await waitFor(() => expect(screen.getByRole('spinbutton', { name: /端口/ })).toHaveValue(8443));
    await userEvent.click(screen.getByRole('button', { name: /开始诊断/ }));
    await waitFor(() => expect(start).toHaveBeenCalledWith(expect.objectContaining({
      target: 'example.com', port: 8443, mode: 'full',
    })));
  });

  it('retries reading the same job after a polling failure', async () => {
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    const start = vi.spyOn(api, 'startDiagnosis').mockResolvedValue({ id: 'job-1', status: 'pending', modules: {} });
    const poll = vi.spyOn(api, 'job').mockRejectedValueOnce(new Error('暂时无法连接'))
      .mockResolvedValue({ id: 'job-1', status: 'completed', current: null, record_id: record.id,
        error: null, created_at: record.created_at, modules: { dns: 'success' }, results: record.modules });
    vi.spyOn(api, 'record').mockResolvedValue(record);
    const done = vi.fn();
    render(<NewDiagnosisPage initialTarget="example.com" onComplete={done} onBack={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: /开始诊断/ }));
    await screen.findByText('暂时无法连接');
    await userEvent.click(screen.getByRole('button', { name: '重试读取进度' }));
    await waitFor(() => expect(done).toHaveBeenCalledWith(record));
    expect(start).toHaveBeenCalledTimes(1);
    expect(poll).toHaveBeenNthCalledWith(2, 'job-1');
  });

  it('validates the target before submitting', async () => {
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    const start = vi.spyOn(api, 'startDiagnosis').mockResolvedValue({ id: 'job-1', status: 'pending', modules: {} });
    render(<NewDiagnosisPage initialTarget="" onComplete={vi.fn()} onBack={vi.fn()} />);
    fireEvent.change(screen.getByRole('textbox', { name: '域名、IP 或网址' }),
      { target: { value: 'https://alice:secret@example.com' } });
    await userEvent.click(screen.getByRole('button', { name: /开始诊断/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('仅支持不含账号密码');
    expect(start).not.toHaveBeenCalled();
  });

  it('submits real parameters, polls progress and opens the stored result', async () => {
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    const start = vi.spyOn(api, 'startDiagnosis').mockResolvedValue({ id: 'job-1', status: 'pending',
      modules: { dns: 'pending', tcp: 'pending', tls: 'pending' } });
    const job: Job = { id: 'job-1', status: 'completed', current: null, record_id: 'test-1',
      error: null, created_at: record.created_at, modules: { dns: 'success', tcp: 'success', tls: 'success' },
      results: record.modules };
    vi.spyOn(api, 'job').mockResolvedValue(job);
    vi.spyOn(api, 'record').mockResolvedValue(record);
    const done = vi.fn();
    render(<NewDiagnosisPage initialTarget="example.com" onComplete={done} onBack={vi.fn()} />);
    await showMoreOptions();
    expect(screen.getByRole('button', { name: '单步超时 3 秒' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /开始诊断/ }));
    await waitFor(() => expect(start).toHaveBeenCalledWith(expect.objectContaining({
      target: 'example.com', mode: 'quick', timeout_seconds: 3, resolver: 'system', allow_local: false,
    })));
    await waitFor(() => expect(done).toHaveBeenCalledWith(record));
  });

  it('saves a validated draft without running a probe', async () => {
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    const draft = vi.spyOn(api, 'draft').mockResolvedValue(undefined);
    const start = vi.spyOn(api, 'startDiagnosis');
    render(<NewDiagnosisPage initialTarget="example.com" onComplete={vi.fn()} onBack={vi.fn()} />);
    await showMoreOptions();
    await userEvent.click(screen.getByRole('button', { name: '保存草稿' }));
    await screen.findByText('草稿已保存');
    expect(draft).toHaveBeenCalledWith({ target: 'example.com', port: null, mode: 'quick' });
    expect(start).not.toHaveBeenCalled();
  });

  it('does not overwrite a chosen mode or timeout when saved defaults arrive late', async () => {
    let resolveSettings!: (value: Settings) => void;
    vi.spyOn(api, 'settings').mockReturnValue(new Promise<Settings>(resolve => { resolveSettings = resolve; }));
    const start = vi.spyOn(api, 'startDiagnosis').mockRejectedValue(new Error('测试停止'));
    render(<NewDiagnosisPage initialTarget="example.com" onComplete={vi.fn()} onBack={vi.fn()} />);
    await choose(/检测模式/, '完整诊断');
    await showMoreOptions();
    await choose(/单步超时/, '5 秒');
    await act(async () => { resolveSettings({ ...settings, default_mode: 'quick', timeout_seconds: 1 }); });
    await userEvent.click(screen.getByRole('button', { name: '开始诊断' }));
    await waitFor(() => expect(start).toHaveBeenCalledWith(expect.objectContaining({ mode: 'full', timeout_seconds: 5 })));
  });

  it('shows explanations only while choosing and supports keyboard selection with focus restored', async () => {
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    render(<NewDiagnosisPage initialTarget="" onComplete={vi.fn()} onBack={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: '检测模式 快速检查' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await userEvent.click(trigger);
    expect(screen.getByRole('option', { name: '完整诊断' })).toHaveAccessibleDescription(/运行所有适用检查/);
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(screen.getByRole('button', { name: '检测模式 完整诊断' })).toHaveFocus();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.queryByText(/运行所有适用检查/)).not.toBeInTheDocument();
  });
});

describe('history and result', () => {
  it('shows the main finding once and puts the next step ahead of technical evidence', () => {
    const [finding] = record.conclusions!;
    render(<DiagnosisResultPage record={{ ...record, summary: finding.title }}
      onHistory={vi.fn()} onEditTarget={vi.fn()} onUpdated={vi.fn()} />);
    expect(screen.getAllByText(finding.title)).toHaveLength(1);
    expect(screen.getByText(finding.confidence)).toBeInTheDocument();
    const step = screen.getByText(finding.next_steps[0]);
    expect(step.compareDocumentPosition(screen.getByText(finding.evidence[0])) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each(['runtime', 'imported'] as const)('edits only locally measured targets and never reruns a %s result automatically', async source => {
    vi.spyOn(api, 'dashboard').mockResolvedValue(emptyDashboard(7));
    vi.spyOn(api, 'health').mockResolvedValue({ version: '0.1.0', platform: 'Windows', engine_available: true });
    vi.spyOn(api, 'settings').mockResolvedValue({ ...settings, language: 'en' });
    vi.spyOn(api, 'record').mockResolvedValue({ ...record, source });
    vi.spyOn(api, 'history').mockResolvedValue({ total: 1, items: [{ ...record, source }] });
    const start = vi.spyOn(api, 'startDiagnosis');
    window.history.replaceState(null, '', '#/result/test-1');
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'View history' }));
    expect(await screen.findByText('1 record')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open example.com' }));
    const action = source === 'runtime' ? 'Edit target' : 'New diagnosis';
    await userEvent.click(await within(screen.getByRole('main')).findByRole('button', { name: action }));
    expect(await screen.findByRole('textbox', { name: 'Domain, IP address or URL' }))
      .toHaveValue(source === 'runtime' ? record.target : '');
    expect(start).not.toHaveBeenCalled();
  });

  it('loads history and filters by target', async () => {
    const history = vi.spyOn(api, 'history').mockResolvedValue({ total: 1, items: [record] });
    render(<HistoryPage onOpen={vi.fn()} onCompare={vi.fn()} onChange={vi.fn()} />);
    await screen.findByText('本次已选检测项目均通过。');
    const search = screen.getByRole('textbox', { name: '按域名或地址筛选历史' });
    await userEvent.type(search, 'example');
    await waitFor(() => expect(history).toHaveBeenLastCalledWith(expect.objectContaining({ target: 'example' })),
      { timeout: 1500 });
    expect(screen.getByText('本次已选检测项目均通过。')).toBeInTheDocument();
  });

  it('retains active history filters when imported records trigger a refresh', async () => {
    const history = vi.spyOn(api, 'history').mockResolvedValue({ total: 1, items: [record] });
    const props = { onOpen: vi.fn(), onCompare: vi.fn(), onChange: vi.fn() };
    const mounted = render(<HistoryPage {...props} refreshKey={0} />);
    await userEvent.type(screen.getByRole('textbox', { name: '按域名或地址筛选历史' }), 'example');
    fireEvent.change(screen.getByLabelText('起始日期'), { target: { value: '2026-10-01' } });
    await waitFor(() => expect(history).toHaveBeenLastCalledWith(expect.objectContaining({ target: 'example' })));
    history.mockClear();
    mounted.rerender(<HistoryPage {...props} refreshKey={1} />);
    await waitFor(() => expect(history).toHaveBeenCalledWith(expect.objectContaining({ target: 'example', since: expect.any(String) })));
    expect(screen.getByRole('textbox', { name: '按域名或地址筛选历史' })).toHaveValue('example');
    expect(screen.getByLabelText('起始日期')).toHaveValue('2026-10-01');
  });

  it('copies only redacted text and identifies imported records', async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const safe = { ...record, source: 'imported' as const, target: 'redacted.invalid' };
    vi.spyOn(api, 'redactedRecord').mockResolvedValue(safe);
    render(<DiagnosisResultPage record={{ ...safe, target: 'https://192.168.1.1/?key=secret' }}
      onHistory={vi.fn()} onEditTarget={vi.fn()} onUpdated={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: '复制结果摘要' }));
    expect(write).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('用户导入，未经重新检测\nredacted.invalid'));
    expect(write.mock.calls[0][0]).not.toMatch(/192\.168|secret/);
  });

  it('shows the rule evidence and exports through the redacted API', async () => {
    const report = vi.spyOn(api, 'downloadReport').mockResolvedValue();
    render(<DiagnosisResultPage record={record} onHistory={vi.fn()} onEditTarget={vi.fn()} onUpdated={vi.fn()} />);
    expect(screen.getByText('本次检查已通过。')).toBeInTheDocument();
    expect(screen.getByText('DNS：获得 A 记录。')).toBeInTheDocument();
    await userEvent.click(screen.getByText('DNS'));
    const details = document.querySelector('details.module-result')!;
    expect(within(details as HTMLElement).getByText(/93.184.215.14/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Markdown/ }));
    await waitFor(() => expect(report).toHaveBeenCalledWith('test-1', 'markdown'));
  });

  it('translates result controls while keeping the original measured evidence intact', async () => {
    localStorage.setItem('netcase.language', 'en');
    render(<LanguageProvider><DiagnosisResultPage record={record} onHistory={vi.fn()} onEditTarget={vi.fn()} onUpdated={vi.fn()} /></LanguageProvider>);
    expect(screen.getByText('Rule version rules-1')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Diagnosis result' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy summary' })).toBeInTheDocument();
    expect(screen.getByText('本次已选检测项目均通过。')).toBeInTheDocument();
    expect(screen.getByText('DNS：获得 A 记录。')).toBeInTheDocument();
    expect(screen.getByText('Original diagnostic evidence is shown in its recorded language.')).toBeInTheDocument();
  });
});

describe('settings and comparison', () => {
  it('saves defaults, changes the applied theme and clears local history', async () => {
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    const save = vi.spyOn(api, 'saveSettings').mockImplementation(async value => value);
    const clear = vi.spyOn(api, 'clearRecords').mockResolvedValue();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const onTheme = vi.fn();
    const onCleared = vi.fn();
    render(<SettingsPage platform="Windows" onTheme={onTheme} onCleared={onCleared} />);
    await screen.findByRole('button', { name: /主题/ });
    await userEvent.click(screen.getByText('数据保存位置'));
    expect(screen.getByText('%LOCALAPPDATA%\\NetCase\\netcase.db')).toBeVisible();
    await choose(/主题/, '深色');
    await choose(/单步超时时间/, '5 秒');
    await userEvent.click(screen.getByRole('button', { name: /保存设置/ }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({
      theme: 'dark', timeout_seconds: 5,
    })));
    expect(onTheme).toHaveBeenCalledWith('dark');
    await userEvent.click(screen.getByRole('button', { name: '清空历史记录' }));
    expect(confirm).toHaveBeenCalled();
    await waitFor(() => expect(clear).toHaveBeenCalled());
    expect(onCleared).toHaveBeenCalled();
  });

  it('locks every editable setting during a delayed save so the response cannot overwrite later choices', async () => {
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    let finishSave!: (value: Settings) => void;
    const save = vi.spyOn(api, 'saveSettings').mockReturnValue(new Promise<Settings>(resolve => { finishSave = resolve; }));
    const onTheme = vi.fn();
    render(<SettingsPage platform="Windows" onTheme={onTheme} onCleared={vi.fn()} />);
    await screen.findByRole('button', { name: /主题/ });
    await choose(/主题/, '深色');
    await choose(/单步超时时间/, '5 秒');
    await userEvent.click(screen.getByText('自定义模式默认模块'));
    await userEvent.click(screen.getByRole('button', { name: '保存设置' }));

    for (const label of [/主题/, /单步超时时间/, /默认模式/]) {
      expect(screen.getByRole('button', { name: label })).toBeDisabled();
    }
    expect(screen.getAllByRole('checkbox')).toHaveLength(6);
    for (const input of screen.getAllByRole('checkbox')) expect(input).toBeDisabled();
    expect(screen.getByRole('button', { name: '保存中…' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /主题/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Ping' }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Ping' })).not.toBeChecked();
    expect(save).toHaveBeenCalledExactlyOnceWith({ ...settings, theme: 'dark', timeout_seconds: 5 });

    await act(async () => { finishSave({ ...settings, theme: 'dark', timeout_seconds: 5 }); });
    expect(await screen.findByText('设置已保存，并会用于下一次诊断')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '主题 深色' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '单步超时时间 5 秒' })).toBeEnabled();
    expect(screen.getByRole('checkbox', { name: 'Ping' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '保存设置' })).toBeDisabled();
    expect(screen.queryByText('有未保存的更改')).not.toBeInTheDocument();
    expect(onTheme).toHaveBeenCalledExactlyOnceWith('dark');
  });

  it('replaces a stale save confirmation with an accurate unsaved state after further edits', async () => {
    vi.spyOn(api, 'settings').mockResolvedValue(settings);
    vi.spyOn(api, 'saveSettings').mockImplementation(async value => value);
    render(<SettingsPage platform="Windows" onTheme={vi.fn()} onCleared={vi.fn()} />);
    await screen.findByRole('button', { name: /主题/ });
    expect(screen.getByRole('button', { name: '保存设置' })).toBeDisabled();
    await choose(/主题/, '深色');
    expect(screen.getByText('有未保存的更改')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '保存设置' }));
    await screen.findByText('设置已保存，并会用于下一次诊断');
    await choose(/单步超时时间/, '5 秒');
    expect(screen.queryByText('设置已保存，并会用于下一次诊断')).not.toBeInTheDocument();
    expect(screen.getByText('有未保存的更改')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '保存设置' })).toBeEnabled();
    await choose(/单步超时时间/, '3 秒');
    expect(screen.queryByText('有未保存的更改')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '保存设置' })).toBeDisabled();
  });

  it('displays condition differences without guessing their cause', async () => {
    const other = { ...record, id: 'test-2', environment: '手机热点',
      created_at: new Date(Date.now() - 60_000).toISOString() };
    vi.spyOn(api, 'compare').mockResolvedValue({
      left: record, right: other,
      conditions_equal: { target: true, network_label: false, resolver: true,
        address_families: true, port: true, modules: true, time: false },
      changes: [], caution: '只描述两次检测的差异。',
    });
    render(<ComparePage left="test-1" right="test-2" onBack={vi.fn()} />);
    expect(await screen.findByText('只描述两次检测的差异。')).toBeInTheDocument();
    expect(screen.getByText('环境：手机热点')).toBeInTheDocument();
  });
});
