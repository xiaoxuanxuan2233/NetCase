import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, CodeXml, FileClock, History, Languages, Menu, Plus, Settings2, Star, Trash2, X } from 'lucide-react';
import { api, isPreview } from './services/api';
import { formatDate, modeName } from './services/format';
import { useDashboard } from './hooks/useDashboard';
import { Logo } from './components/Primitives';
import { TargetForm } from './components/TargetForm';
import { NewDiagnosisPage } from './pages/NewDiagnosisPage';
import { DiagnosisResultPage } from './pages/DiagnosisResultPage';
import { HistoryPage } from './pages/HistoryPage';
import { ComparePage } from './pages/ComparePage';
import { SettingsPage } from './pages/SettingsPage';
import { LanguageProvider, useI18n } from './i18n';
import type { DiagnosisRecord, Draft, Settings } from './types';

type View = 'diagnose' | 'saved' | 'result' | 'history' | 'compare' | 'settings';
const validViews: View[] = ['diagnose', 'saved', 'result', 'history', 'compare', 'settings'];
function route(): { view: View; id: string | null; pair: [string, string] | null } {
  const [path, query] = window.location.hash.slice(2).split('?');
  const [name, id] = path.split('/');
  const params = new URLSearchParams(query || '');
  return { view: validViews.includes(name as View) ? name as View : 'diagnose',
    id: name === 'result' ? id || null : null,
    pair: name === 'compare' && params.get('left') && params.get('right')
      ? [params.get('left')!, params.get('right')!] : null };
}
function systemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' as const : 'light' as const;
}
function initialTheme(): 'light' | 'dark' {
  try { const saved = localStorage.getItem('netcase.theme'); if (saved === 'dark' || saved === 'light') return saved; }
  catch { /* Preferences are optional. */ }
  return systemTheme();
}

export default function App() { return <LanguageProvider><NetCaseApp /></LanguageProvider>; }
function NetCaseApp() {
  const { language, setLanguage, t } = useI18n();
  const [theme, setTheme] = useState(initialTheme);
  const [themeMode, setThemeMode] = useState<Settings['theme']>('system');
  const [revision, setRevision] = useState(0);
  const [diagnosisKey, setDiagnosisKey] = useState(0);
  const [favoriteForm, setFavoriteForm] = useState(false);
  const [menu, setMenu] = useState(false);
  const [notice, setNotice] = useState('');
  const [mutating, setMutating] = useState(false);
  const [location, setLocation] = useState(route);
  const [selectedRecord, setSelectedRecord] = useState<DiagnosisRecord | null>(null);
  const [recordError, setRecordError] = useState('');
  const [diagnosticTarget, setDiagnosticTarget] = useState('');
  const [diagnosticDraft, setDiagnosticDraft] = useState<Draft | undefined>();
  const input = useRef<HTMLInputElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLElement>(null);
  const main = useRef<HTMLElement>(null);
  const languageChanged = useRef(false);
  const pendingLanguage = useRef(Promise.resolve());
  function changeLanguage(next: typeof language) {
    languageChanged.current = true;
    setLanguage(next);
    pendingLanguage.current = pendingLanguage.current.then(() => api.saveLanguage(next))
      .catch(() => {
        setNotice(next === 'en' ? 'Language changed for this session. Could not save it locally.'
          : '语言已切换，但未能保存到本机。');
      });
  }
  const state = useDashboard(7, revision);
  useEffect(() => {
    if (!menu) return;
    navigation.current?.querySelector('button')?.focus();
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') {
      setMenu(false); menuButton.current?.focus();
    } };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [menu]);
  useEffect(() => {
    const handler = () => { setLocation(route()); setRecordError(''); };
    window.addEventListener('hashchange', handler);
    return () => window.removeEventListener('hashchange', handler);
  }, []);
  useEffect(() => {
    let alive = true;
    api.settings().then(s => {
      if (!alive) return;
      if (s.language && !languageChanged.current) setLanguage(s.language);
      setThemeMode(s.theme);
      setTheme(s.theme === 'system' ? systemTheme() : s.theme);
    })
      .catch(() => { /* The service banner provides retry. */ });
    return () => { alive = false; };
  }, [setLanguage]);
  useEffect(() => {
    if (themeMode !== 'system' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setTheme(media.matches ? 'dark' : 'light');
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [themeMode]);
  useEffect(() => {
    if (location.view !== 'result' || !location.id || selectedRecord?.id === location.id) return;
    let alive = true;
    api.record(location.id).then(record => { if (alive) setSelectedRecord(record); })
      .catch(e => { if (alive) setRecordError(e instanceof Error ? e.message : '记录加载失败 / Failed to load record'); });
    return () => { alive = false; };
  }, [location.view, location.id, selectedRecord?.id]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('netcase.theme', theme); } catch { /* Keep the in-memory preference. */ }
  }, [theme]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 6500);
    return () => clearTimeout(timer);
  }, [notice]);
  function navigate(view: View, suffix = '') {
    setRecordError(''); setMenu(false); setFavoriteForm(false);
    setLocation({ view, id: view === 'result' ? suffix : null, pair: null });
    window.location.assign(`#/${view}${suffix ? `/${suffix}` : ''}`);
    window.scrollTo?.(0, 0);
  }
  function start(target = '', draft?: Draft) {
    setDiagnosticTarget(target); setDiagnosticDraft(draft); setDiagnosisKey(v => v + 1); navigate('diagnose');
  }
  function openRecord(record: DiagnosisRecord) { setSelectedRecord(record); navigate('result', record.id); }
  const completed = useCallback((record: DiagnosisRecord) => {
    setSelectedRecord(record); setRevision(v => v + 1);
    setLocation({ view: 'result', id: record.id, pair: null });
    window.location.assign(`#/result/${record.id}`); window.scrollTo?.(0, 0);
  }, []);
  function compare(left: string, right: string) {
    window.location.assign(`#/compare?left=${encodeURIComponent(left)}&right=${encodeURIComponent(right)}`);
    setLocation({ view: 'compare', id: null, pair: [left, right] }); window.scrollTo?.(0, 0);
  }
  async function remove(kind: 'favorites' | 'drafts', id: string) {
    if (mutating) return;
    setMutating(true);
    try { await api.remove(kind, id); setRevision(v => v + 1); }
    catch (e) { setNotice(e instanceof Error ? e.message : t('操作失败，请重试', 'Could not remove item. Please retry.')); }
    finally { setMutating(false); }
  }
  async function importFile(file: File | undefined) {
    if (!file || mutating) return;
    setMutating(true);
    try { const result = await api.importFile(file);
      setNotice(t(`已导入 ${result.imported} 条记录，跳过 ${result.skipped} 条重复记录`,
        `Imported ${result.imported} records; skipped ${result.skipped} duplicates.`)); }
    catch (e) { setNotice(e instanceof Error ? e.message : t('导入失败', 'Import failed')); }
    finally { setMutating(false); setRevision(v => v + 1); }
  }
  const navItems = [
    { view: 'diagnose' as const, label: t('新建诊断', 'New diagnosis'), icon: Plus },
    { view: 'history' as const, label: t('历史记录', 'History'), icon: History },
    { view: 'saved' as const, label: t('收藏与草稿', 'Saved'), icon: Star },
    { view: 'settings' as const, label: t('设置', 'Settings'), icon: Settings2 },
  ];
  return <div className="app-shell">
    <a className="skip-link" href="#main" onClick={event => {
      event.preventDefault(); main.current?.focus(); main.current?.scrollIntoView?.({ block: 'start' });
    }}>{t('跳转到主要内容', 'Skip to content')}</a>
    {menu && <button className="sidebar-backdrop" aria-label={t('关闭导航', 'Close navigation')} onClick={() => {
      setMenu(false); menuButton.current?.focus();
    }} />}
    <aside id="main-navigation" ref={navigation} className={`sidebar ${menu ? 'open' : ''}`} aria-label={t('主导航', 'Main navigation')}>
      <Logo /><nav>{navItems.map(({ view, label, icon: Icon }) => <button key={view}
        className={`nav-item ${location.view === view ? 'active' : ''}`} aria-current={location.view === view ? 'page' : undefined}
        onClick={() => view === 'diagnose' ? start() : navigate(view)}><Icon size={18} />{label}</button>)}</nav>
      <a className="nav-item project-link" href="https://github.com/xiaoxuanxuan2233/NetCase" target="_blank" rel="noreferrer">
        <CodeXml size={18} />GitHub<ArrowUpRight size={15} /></a>
    </aside>
    <div className="main-shell"><header className="topbar">
      <button ref={menuButton} className="icon-button mobile-menu" aria-label={t('打开导航', 'Open navigation')}
        aria-expanded={menu} aria-controls="main-navigation" onClick={() => setMenu(value => !value)}><Menu size={21} /></button>
      <label className="language-switch"><Languages size={17} /><span>语言 / Language</span>
        <span className="language-choice">
          <select aria-label="语言 / Language" value={language} onChange={e => changeLanguage(e.target.value === 'en' ? 'en' : 'zh-CN')}>
            <option value="zh-CN">简体中文</option><option value="en">English</option>
          </select><ChevronDown size={14} aria-hidden="true" />
        </span>
      </label>
    </header>
    <main id="main" ref={main} tabIndex={-1} className={`main-content ${location.view === 'diagnose' ? 'main-diagnosis' : ''}`}>
      {state.error && <div className="service-error" role="alert"><span>{t('本地服务未连接：', 'Local service unavailable: ')}{state.error}</span>
        <button className="text-button" onClick={() => setRevision(v => v + 1)}>{t('重新连接', 'Retry connection')}</button></div>}
      {isPreview && <p className="preview-banner">{t('当前为界面预览，实际检测需要启动本地版 NetCase。', 'UI preview. Start the local NetCase app to run a diagnosis.')}</p>}
      {location.view === 'diagnose' ? <NewDiagnosisPage key={diagnosisKey} initialTarget={diagnosticTarget} initialDraft={diagnosticDraft}
        onBack={() => { setRevision(v => v + 1); navigate('saved'); }} onComplete={completed} />
        : location.view === 'saved' ? <>
          <div className="page-heading"><h1>{t('收藏与草稿', 'Saved')}</h1><button className="button secondary" onClick={() => setFavoriteForm(true)} disabled={mutating}>
            <Plus size={17} />{t('添加收藏', 'Add favorite')}</button></div>
          {state.loading ? <p role="status">{t('正在读取本地数据…', 'Loading saved items…')}</p> : state.data && <div className="saved-sections">
            <section><h2><Star size={18} />{t('收藏', 'Favorites')}</h2>{state.data.favorites.length ? <ul className="saved-list">{state.data.favorites.map(f => <li key={f.id}>
              <button className="saved-target" onClick={() => start(f.target)}><strong>{f.label || f.target}</strong>{f.label && <small>{f.target}</small>}</button>
              <button className="button secondary" onClick={() => start(f.target)}>{t('检测', 'Check')}</button>
              <button className="icon-button" aria-label={t(`移除收藏 ${f.target}`, `Remove favorite ${f.target}`)} disabled={mutating}
                onClick={() => void remove('favorites', f.id)}><Trash2 size={17} /></button></li>)}</ul> : <p className="empty-copy">{t('还没有收藏的地址。', 'No favorites yet.')}</p>}</section>
            <section><h2><FileClock size={18} />{t('草稿', 'Drafts')}</h2>{state.data.drafts.length ? <ul className="saved-list">{state.data.drafts.map(d => <li key={d.id}>
              <div className="saved-target"><strong>{d.target}</strong><small>{modeName(d.mode, language)} · {d.port ? `${t('端口', 'Port')} ${d.port}` : t('默认端口', 'Default port')} · {formatDate(d.created_at, language)}</small></div>
              <button className="button secondary" onClick={() => start(d.target, d)}>{t('继续', 'Resume')}</button>
              <button className="icon-button" aria-label={t(`移除草稿 ${d.target}`, `Remove draft ${d.target}`)} disabled={mutating}
                onClick={() => void remove('drafts', d.id)}><Trash2 size={17} /></button></li>)}</ul> : <p className="empty-copy">{t('还没有保存的草稿。', 'No drafts yet.')}</p>}</section>
          </div>}
        </> : location.view === 'result' ? selectedRecord && selectedRecord.id === location.id
          ? <DiagnosisResultPage key={selectedRecord.id} record={selectedRecord} onUpdated={record => { setSelectedRecord(record); setRevision(v => v + 1); }}
            onEditTarget={() => start(selectedRecord.source === 'runtime' ? selectedRecord.target : '')}
            onHistory={() => navigate('history')} />
          : <div className="history-empty">{recordError ? <p role="alert">{recordError}</p> : t('正在加载诊断记录…', 'Loading record…')}
            <button className="text-button" onClick={() => navigate('history')}>{t('返回历史', 'Back to history')}</button></div>
        : location.view === 'history' ? <HistoryPage refreshKey={revision} onOpen={openRecord} onCompare={compare}
          onImport={isPreview ? undefined : () => input.current?.click()} importing={mutating}
          onChange={() => { setSelectedRecord(null); setRevision(v => v + 1); }} />
        : location.view === 'compare' && location.pair ? <ComparePage key={location.pair.join('/')} left={location.pair[0]} right={location.pair[1]} onBack={() => navigate('history')} />
        : location.view === 'settings' ? <SettingsPage platform={state.health?.platform || ''}
          onTheme={value => { setThemeMode(value); setTheme(value === 'system' ? systemTheme() : value); }} onCleared={() => { setSelectedRecord(null); setRevision(v => v + 1); }} />
        : <div className="history-empty"><p>{t('请选择两条记录进行比较。', 'Choose two records to compare.')}</p>
          <button className="button primary" onClick={() => navigate('history')}>{t('打开历史记录', 'Open history')}</button></div>}
    </main></div>
    <input hidden type="file" ref={input} accept=".json,application/json" aria-label={t('导入 NetCase 报告', 'Import NetCase report')}
      onChange={e => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
    {favoriteForm && <TargetForm kind="favorite" initial="" onClose={() => setFavoriteForm(false)} onSaved={() => {
      setNotice(t('目标已收藏', 'Favorite saved')); setFavoriteForm(false); setRevision(v => v + 1);
    }} />}
    {notice && <div className="toast" role="status"><span>{notice}</span><button className="icon-button" onClick={() => setNotice('')}
      aria-label={t('关闭提示', 'Dismiss message')}><X size={17} /></button></div>}
  </div>;
}
