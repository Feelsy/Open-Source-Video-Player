import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarClock,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Subtitles,
  Terminal,
} from 'lucide-react';
import { WatchHistoryEntry } from '../types';
import { formatDurationCompact } from '../utils/appWatchHistory';
import {
  analyzeHistoryWithPython,
  fetchPythonStatus,
  parseSubtitlesWithPython,
  planPacingWithPython,
  PythonCapabilities,
  PythonHistoryAnalysisResponse,
  PythonHistoryExportFormat,
  PythonPacingPlanResponse,
  PythonSubtitleParseResponse,
  triggerTextDownload,
} from '../utils/pythonEngine';
import { ActionableErrorBanner } from './StateViews';

type PythonToolTab = 'analytics' | 'subtitles' | 'pacing';

interface PythonToolboxPanelProps {
  entries: WatchHistoryEntry[];
}

export const PythonToolboxPanel: React.FC<PythonToolboxPanelProps> = ({ entries }) => {
  const [activeTool, setActiveTool] = useState<PythonToolTab>('analytics');
  const [status, setStatus] = useState<PythonCapabilities | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Analytics & Export state
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysis, setAnalysis] = useState<PythonHistoryAnalysisResponse | null>(null);
  const [exportingFormat, setExportingFormat] = useState<PythonHistoryExportFormat>('none');
  const [notice, setNotice] = useState<string>('');

  // Subtitles & Chapters state
  const [subtitleInput, setSubtitleInput] = useState<string>('');
  const [chapterGapSec, setChapterGapSec] = useState<number>(12);
  const [isParsingSubs, setIsParsingSubs] = useState<boolean>(false);
  const [subtitleResult, setSubtitleResult] = useState<PythonSubtitleParseResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState<string>('');

  // Pacing Planner state
  const historyTotalMinutes = useMemo(() => {
    const totalSec = entries.reduce((sum, e) => sum + (e.durationSec || e.lastPositionSec || 0), 0);
    return Math.max(1, Math.round(totalSec / 60));
  }, [entries]);

  const [totalMinutes, setTotalMinutes] = useState<number>(180);
  const [targetBudgetMinutes, setTargetBudgetMinutes] = useState<number>(60);
  const [dailyMinutes, setDailyMinutes] = useState<number>(45);
  const [breakEveryMinutes, setBreakEveryMinutes] = useState<number>(25);
  const [breakDurationMinutes, setBreakDurationMinutes] = useState<number>(5);
  const [currentSpeed, setCurrentSpeed] = useState<number>(2);
  const [isPlanning, setIsPlanning] = useState<boolean>(false);
  const [pacingResult, setPacingResult] = useState<PythonPacingPlanResponse | null>(null);

  useEffect(() => {
    let active = true;
    void fetchPythonStatus().then((res) => {
      if (active) setStatus(res);
    });
    return () => {
      active = false;
    };
  }, []);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 3200);
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 2200);
    } catch {
      setErrorMsg('Clipboard access was blocked by your browser.');
    }
  };

  const handleRunAnalytics = async (exportFormat: PythonHistoryExportFormat = 'none') => {
    setErrorMsg('');
    if (exportFormat === 'none') {
      setIsAnalyzing(true);
    } else {
      setExportingFormat(exportFormat);
    }
    try {
      const res = await analyzeHistoryWithPython(entries, exportFormat);
      if (!res.ok) {
        setErrorMsg(res.error || 'Python analysis failed.');
        return;
      }
      setAnalysis(res);
      if (exportFormat !== 'none' && res.exportContent && res.exportFilename) {
        triggerTextDownload(
          res.exportContent,
          res.exportFilename,
          res.exportMime || 'text/plain;charset=utf-8'
        );
        flashNotice(`Downloaded ${res.exportFilename} via Python.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to run Python analytics.');
    } finally {
      setIsAnalyzing(false);
      setExportingFormat('none');
    }
  };

  const handleParseSubtitles = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!subtitleInput.trim()) {
      setErrorMsg('Paste SRT, WebVTT, or timestamped chapter text first.');
      return;
    }
    setIsParsingSubs(true);
    try {
      const res = await parseSubtitlesWithPython(subtitleInput, chapterGapSec);
      if (!res.ok) {
        setErrorMsg(res.error || 'Could not parse subtitles.');
        return;
      }
      setSubtitleResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Subtitle parsing failed.');
    } finally {
      setIsParsingSubs(false);
    }
  };

  const handlePlanPacing = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setIsPlanning(true);
    try {
      const res = await planPacingWithPython({
        totalMinutes,
        targetBudgetMinutes,
        dailyMinutes,
        breakEveryMinutes,
        breakDurationMinutes,
        currentSpeed,
      });
      if (!res.ok) {
        setErrorMsg(res.error || 'Could not generate pacing schedule.');
        return;
      }
      setPacingResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Pacing calculation failed.');
    } finally {
      setIsPlanning(false);
    }
  };

  const toolTabs: Array<{ id: PythonToolTab; label: string; icon: React.ReactNode }> = [
    { id: 'analytics', label: 'Analytics & Export', icon: <BarChart3 className="w-3.5 h-3.5" /> },
    { id: 'subtitles', label: 'Subtitles & Chapters', icon: <Subtitles className="w-3.5 h-3.5" /> },
    { id: 'pacing', label: 'Pacing Planner', icon: <CalendarClock className="w-3.5 h-3.5" /> },
  ];

  return (
    <section
      aria-label="Python Toolbox"
      className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-base sm:text-lg font-bold text-[#E6F1FF] flex items-center gap-2">
            <Terminal className="w-4 h-4 text-[#00F0FF] shrink-0" />
            Python Toolkit
          </h2>
          <p className="text-xs text-[#8A9BB8] mt-0.5">
            {status?.ok
              ? `Python ${status.pythonVersion} · Isolated standard library · Analytics, subtitle parsing & schedule math`
              : status
                ? status.error || 'Python helper is currently unavailable'
                : 'Checking Python runtime...'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#070910] border border-[#23304C]">
          {toolTabs.map((tab) => {
            const active = activeTool === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTool(tab.id);
                  setErrorMsg('');
                }}
                className={`min-h-[38px] px-3 rounded-md inline-flex items-center gap-1.5 text-xs font-semibold transition whitespace-nowrap ${
                  active
                    ? 'bg-[#151B2B] text-[#00F0FF] border border-[#00F0FF]/45'
                    : 'text-[#8A9BB8] border border-transparent hover:text-[#E6F1FF]'
                }`}
              >
                {tab.icon}
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {errorMsg && (
        <ActionableErrorBanner
          error={errorMsg}
          onDismiss={() => setErrorMsg('')}
        />
      )}

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg bg-[#070910] border border-[#00F0FF]/40 px-3 py-2 text-xs text-[#00F0FF]"
        >
          {notice}
        </div>
      )}

      {/* TAB 1: ANALYTICS & SAFE EXPORTS */}
      {activeTool === 'analytics' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#C7D4EA] max-w-2xl leading-relaxed">
              Run Python <code className="text-[#00F0FF]">statistics</code> &amp;{' '}
              <code className="text-[#00F0FF]">collections</code> analysis over your {entries.length}{' '}
              saved history {entries.length === 1 ? 'item' : 'items'} to compute median speed, P90 pace,
              consistency, peak hours, and per-site speed recommendations—or export formula-safe reports.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleRunAnalytics('none')}
                disabled={isAnalyzing || entries.length === 0 || !status?.ok}
                className="rounded-lg border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 min-h-[40px] px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {isAnalyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BarChart3 className="w-3.5 h-3.5" />}
                Analyze History
              </button>
              <button
                type="button"
                onClick={() => void handleRunAnalytics('csv')}
                disabled={exportingFormat !== 'none' || entries.length === 0 || !status?.ok}
                className="min-h-[40px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 inline-flex items-center gap-1.5 transition disabled:opacity-50"
              >
                {exportingFormat === 'csv' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5 text-[#00F0FF]" />}
                CSV
              </button>
              <button
                type="button"
                onClick={() => void handleRunAnalytics('markdown')}
                disabled={exportingFormat !== 'none' || entries.length === 0 || !status?.ok}
                className="min-h-[40px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 inline-flex items-center gap-1.5 transition disabled:opacity-50"
              >
                {exportingFormat === 'markdown' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5 text-[#00F0FF]" />}
                Markdown
              </button>
              <button
                type="button"
                onClick={() => void handleRunAnalytics('json')}
                disabled={exportingFormat !== 'none' || entries.length === 0 || !status?.ok}
                className="min-h-[40px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 inline-flex items-center gap-1.5 transition disabled:opacity-50"
              >
                {exportingFormat === 'json' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5 text-[#00F0FF]" />}
                JSON
              </button>
            </div>
          </div>

          {entries.length === 0 && (
            <p className="text-xs text-[#8A9BB8] rounded-lg bg-[#070910] border border-[#23304C] p-3">
              Watch a video in Speed Lab first so Python has history records to analyze and export.
            </p>
          )}

          {isAnalyzing && !analysis && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" role="status" aria-busy="true">
              {[1, 2, 3, 4].map((k) => (
                <div key={k} className="vx-skeleton h-20 rounded-lg border border-[#23304C]" />
              ))}
            </div>
          )}

          {analysis?.summary && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-4 border-y border-[#1E2A42] py-4">
                <div>
                  <p className="text-xs text-[#8A9BB8]">Median Speed</p>
                  <p className="mt-1 font-display font-mono-tabular text-xl font-bold text-[#00F0FF]">
                    {analysis.summary.medianSpeed.toFixed(2)}x
                  </p>
                  <p className="text-[11px] font-mono-tabular text-[#8A9BB8] mt-0.5">
                    Mean {analysis.summary.meanSpeed.toFixed(2)}x · P90 {analysis.summary.p90Speed.toFixed(2)}x
                  </p>
                </div>

                <div>
                  <p className="text-xs text-[#8A9BB8]">Speed Consistency</p>
                  <p className="mt-1 font-display text-lg font-bold text-[#E6F1FF]">
                    {analysis.summary.consistencyLabel}
                  </p>
                  <p className="text-[11px] font-mono-tabular text-[#8A9BB8] mt-0.5">
                    Std dev {analysis.summary.stdDevSpeed.toFixed(2)}x
                  </p>
                </div>

                <div>
                  <p className="text-xs text-[#8A9BB8]">Peak Viewing Window</p>
                  <p className="mt-1 font-display text-lg font-bold text-[#E6F1FF]">
                    {analysis.summary.peakWeekday}
                  </p>
                  <p className="text-[11px] font-mono-tabular text-[#8A9BB8] mt-0.5">
                    {analysis.summary.peakHourUtc !== null
                      ? `Most active ~${String(analysis.summary.peakHourUtc).padStart(2, '0')}:00 UTC`
                      : 'Not enough timestamps'}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-[#8A9BB8]">Efficiency Gain</p>
                  <p className="mt-1 font-display font-mono-tabular text-xl font-bold text-[#00FF88]">
                    {analysis.summary.efficiencyGainPct.toFixed(1)}%
                  </p>
                  <p className="text-[11px] font-mono-tabular text-[#8A9BB8] mt-0.5">
                    Range {analysis.summary.minSpeed.toFixed(1)}x–{analysis.summary.maxSpeed.toFixed(1)}x
                  </p>
                </div>
              </div>

              {analysis.domains && analysis.domains.length > 0 && (
                <div className="overflow-x-auto rounded-lg bg-[#070910] border border-[#23304C]">
                  <table className="w-full text-left min-w-[560px] text-xs">
                    <thead>
                      <tr className="text-[#8A9BB8]">
                        <th className="py-2.5 px-3 font-semibold">Domain</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Videos</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Median</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Recommended</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Completion</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Time Saved</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analysis.domains.map((dom) => (
                        <tr key={dom.domain}>
                          <td className="py-2.5 px-3 font-medium text-[#E6F1FF]">{dom.domain}</td>
                          <td className="py-2.5 px-3 text-right font-mono-tabular text-[#C7D4EA]">
                            {dom.videos}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-tabular text-[#C7D4EA]">
                            {dom.medianSpeed.toFixed(2)}x
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-tabular font-semibold text-[#00F0FF]">
                            {dom.recommendedSpeed.toFixed(2)}x
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-tabular text-[#C7D4EA]">
                            {dom.completionRatePct.toFixed(0)}%
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-tabular text-[#00FF88]">
                            {formatDurationCompact(Math.max(0, dom.timeSavedSec))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SUBTITLES & CHAPTER EXTRACTOR */}
      {activeTool === 'subtitles' && (
        <form onSubmit={handleParseSubtitles} className="space-y-3.5">
          <div className="space-y-1.5">
            <label htmlFor="vx-py-sub-input" className="text-xs font-semibold text-[#C7D4EA]">
              Paste SRT, WebVTT (.vtt), or timestamped notes
            </label>
            <textarea
              id="vx-py-sub-input"
              rows={5}
              value={subtitleInput}
              onChange={(e) => setSubtitleInput(e.target.value)}
              placeholder={
                'WEBVTT\n\n00:00:00.000 --> 00:00:04.200\nWelcome to the walkthrough\n\n00:00:32.000 --> 00:00:38.500\nSetting up custom speed presets'
              }
              className="w-full rounded-lg bg-[#070910] border border-[#23304C] p-3 text-xs font-mono-tabular text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <label className="space-y-1 text-xs text-[#C7D4EA]">
              <span className="block">Auto-chapter pause gap (sec)</span>
              <input
                type="number"
                min={2}
                max={300}
                value={chapterGapSec}
                onChange={(e) => setChapterGapSec(Math.max(2, Math.min(300, Number(e.target.value) || 12)))}
                className="w-28 min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs font-mono-tabular text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF]"
              />
            </label>

            <button
              type="submit"
              disabled={isParsingSubs || !status?.ok}
              className="rounded-lg border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 min-h-[40px] px-4 inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {isParsingSubs ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Subtitles className="w-3.5 h-3.5" />}
              Parse with Python
            </button>
          </div>

          {subtitleResult?.ok && (
            <div className="space-y-3 rounded-lg bg-[#070910] border border-[#23304C] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8A9BB8]">
                <span className="font-mono-tabular">
                  Format: <strong className="text-[#E6F1FF] uppercase">{subtitleResult.format}</strong>
                  {' · '}
                  {subtitleResult.cueCount} cues
                  {' · '}
                  {subtitleResult.wordCount} words
                  {' · '}
                  {subtitleResult.wordsPerMinute} WPM
                  {' · '}
                  {subtitleResult.durationLabel}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyText('chapters', subtitleResult.chaptersText || '')}
                    className="min-h-[34px] px-2.5 rounded-md bg-[#151B2B] border border-[#293858] text-[11px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 inline-flex items-center gap-1"
                  >
                    {copiedKey === 'chapters' ? <Check className="w-3 h-3 text-[#00FF88]" /> : <Copy className="w-3 h-3 text-[#00F0FF]" />}
                    Copy Chapters
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerTextDownload(
                        subtitleResult.transcript || '',
                        'velox-transcript.txt'
                      )
                    }
                    className="min-h-[34px] px-2.5 rounded-md bg-[#151B2B] border border-[#293858] text-[11px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 inline-flex items-center gap-1"
                  >
                    <Download className="w-3 h-3 text-[#00F0FF]" />
                    Transcript .txt
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#00F0FF]">Detected Chapters ({subtitleResult.chapters?.length || 0})</p>
                  <pre className="p-3 text-[11px] text-[#E6F1FF] max-h-48 overflow-y-auto whitespace-pre-wrap">
                    {subtitleResult.chaptersText || 'No chapter markers detected.'}
                  </pre>
                </div>
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#C7D4EA]">Clean Transcript</p>
                  <pre className="p-3 text-[11px] text-[#C7D4EA] max-h-48 overflow-y-auto whitespace-pre-wrap">
                    {subtitleResult.transcript || ''}
                  </pre>
                </div>
              </div>
            </div>
          )}
        </form>
      )}

      {/* TAB 3: PACING & SCHEDULE PLANNER */}
      {activeTool === 'pacing' && (
        <form onSubmit={handlePlanPacing} className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <label className="space-y-1 text-[11px] text-[#C7D4EA]">
              <span className="block">Total video min</span>
              <input
                type="number"
                min={1}
                max={100000}
                value={totalMinutes}
                onChange={(e) => setTotalMinutes(Math.max(1, Number(e.target.value) || 1))}
                className="w-full min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] px-2.5 text-xs font-mono-tabular text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF]"
              />
            </label>

            <label className="space-y-1 text-[11px] text-[#C7D4EA]">
              <span className="block">Goal budget min</span>
              <input
                type="number"
                min={0}
                max={100000}
                value={targetBudgetMinutes}
                onChange={(e) => setTargetBudgetMinutes(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] px-2.5 text-xs font-mono-tabular text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF]"
              />
            </label>

            <label className="space-y-1 text-[11px] text-[#C7D4EA]">
              <span className="block">Daily min</span>
              <input
                type="number"
                min={5}
                max={960}
                value={dailyMinutes}
                onChange={(e) => setDailyMinutes(Math.max(5, Math.min(960, Number(e.target.value) || 45)))}
                className="w-full min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] px-2.5 text-xs font-mono-tabular text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF]"
              />
            </label>

            <label className="space-y-1 text-[11px] text-[#C7D4EA]">
              <span className="block">Planned speed (x)</span>
              <input
                type="number"
                step={0.25}
                min={0.25}
                max={20}
                value={currentSpeed}
                onChange={(e) => setCurrentSpeed(Math.max(0.25, Math.min(20, Number(e.target.value) || 1.5)))}
                className="w-full min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] px-2.5 text-xs font-mono-tabular text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF]"
              />
            </label>

            <label className="space-y-1 text-[11px] text-[#C7D4EA]">
              <span className="block">Break every (min)</span>
              <input
                type="number"
                min={0}
                max={240}
                value={breakEveryMinutes}
                onChange={(e) => setBreakEveryMinutes(Math.max(0, Math.min(240, Number(e.target.value) || 0)))}
                className="w-full min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] px-2.5 text-xs font-mono-tabular text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF]"
              />
            </label>

            <label className="space-y-1 text-[11px] text-[#C7D4EA]">
              <span className="block">Break length (min)</span>
              <input
                type="number"
                min={0}
                max={60}
                value={breakDurationMinutes}
                onChange={(e) => setBreakDurationMinutes(Math.max(0, Math.min(60, Number(e.target.value) || 0)))}
                className="w-full min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] px-2.5 text-xs font-mono-tabular text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={isPlanning || !status?.ok}
              className="rounded-lg border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 min-h-[40px] px-4 inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {isPlanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarClock className="w-3.5 h-3.5" />}
              Build Schedule
            </button>
            {entries.length > 0 && (
              <button
                type="button"
                onClick={() => setTotalMinutes(historyTotalMinutes)}
                className="min-h-[40px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/50 hover:text-[#E6F1FF] transition"
              >
                Use History Total ({historyTotalMinutes}m)
              </button>
            )}
          </div>

          {pacingResult?.ok && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-4 border-y border-[#1E2A42] py-4">
                <div>
                  <p className="text-xs text-[#8A9BB8]">Speed for Goal</p>
                  <p className="mt-1 font-display font-mono-tabular text-xl font-bold text-[#00F0FF]">
                    {pacingResult.recommendedSpeed?.toFixed(2)}x
                  </p>
                  <p className="text-[11px] text-[#8A9BB8] mt-0.5">
                    {pacingResult.exceedsVeloxMax
                      ? `Needs ${pacingResult.exactRequiredSpeed?.toFixed(1)}x (capped at 20x)`
                      : `Finishes in ${pacingResult.effectiveWatchLabel}`}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-[#8A9BB8]">Time Saved</p>
                  <p className="mt-1 font-display font-mono-tabular text-xl font-bold text-[#00FF88]">
                    {pacingResult.timeSavedLabel}
                  </p>
                  <p className="text-[11px] font-mono-tabular text-[#8A9BB8] mt-0.5">
                    vs {pacingResult.totalDurationLabel} at 1x
                  </p>
                </div>

                <div>
                  <p className="text-xs text-[#8A9BB8]">Days at {pacingResult.currentSpeed?.toFixed(2)}x</p>
                  <p className="mt-1 font-display font-mono-tabular text-xl font-bold text-[#E6F1FF]">
                    {pacingResult.totalDaysAtCurrentSpeed}
                    {pacingResult.scheduleTruncated ? '+' : ''} days
                  </p>
                  <p className="text-[11px] font-mono-tabular text-[#8A9BB8] mt-0.5">
                    {dailyMinutes}m watch budget / day
                  </p>
                </div>

                <div>
                  <p className="text-xs text-[#8A9BB8]">Projected Finish</p>
                  <p className="mt-1 font-display font-mono-tabular text-lg font-bold text-[#E6F1FF]">
                    {pacingResult.projectedFinishDate}
                  </p>
                  <p className="text-[11px] text-[#8A9BB8] mt-0.5">Includes scheduled breaks</p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div className="overflow-x-auto rounded-lg bg-[#070910] border border-[#23304C]">
                  <table className="w-full text-left text-xs min-w-[300px]">
                    <thead>
                      <tr className="text-[#8A9BB8]">
                        <th className="py-2 px-3 font-semibold">Speed</th>
                        <th className="py-2 px-3 font-semibold text-right">Watch Time</th>
                        <th className="py-2 px-3 font-semibold text-right">Saved</th>
                        <th className="py-2 px-3 font-semibold text-right">Days</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pacingResult.speedMatrix?.map((row) => (
                        <tr key={row.speed}>
                          <td className="py-2 px-3 font-mono-tabular font-semibold text-[#00F0FF]">
                            {row.speed}x
                          </td>
                          <td className="py-2 px-3 text-right font-mono-tabular text-[#E6F1FF]">
                            {row.realLabel}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-tabular text-[#00FF88]">
                            {row.savedLabel}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-tabular text-[#C7D4EA]">
                            {row.daysAtDailyBudget}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="overflow-x-auto rounded-lg bg-[#070910] border border-[#23304C] max-h-72 overflow-y-auto">
                  <table className="w-full text-left text-xs min-w-[320px]">
                    <thead>
                      <tr className="text-[#8A9BB8]">
                        <th className="py-2 px-3 font-semibold">Day</th>
                        <th className="py-2 px-3 font-semibold">Date</th>
                        <th className="py-2 px-3 font-semibold text-right">Media</th>
                        <th className="py-2 px-3 font-semibold text-right">Session</th>
                        <th className="py-2 px-3 font-semibold text-right">Done</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pacingResult.schedule?.map((day) => (
                        <tr key={day.day}>
                          <td className="py-2 px-3 font-mono-tabular text-[#C7D4EA]">#{day.day}</td>
                          <td className="py-2 px-3 font-mono-tabular text-[#E6F1FF]">
                            {day.weekday} {day.date}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-tabular text-[#C7D4EA]">
                            {Math.round(day.mediaMinutes)}m
                          </td>
                          <td className="py-2 px-3 text-right font-mono-tabular text-[#00F0FF]">
                            {Math.round(day.totalWithBreaksMinutes)}m
                          </td>
                          <td className="py-2 px-3 text-right font-mono-tabular text-[#00FF88]">
                            {day.progressPct.toFixed(0)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </form>
      )}
    </section>
  );
};
