'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  Table, TableBody, TableCell, TableHead, TableRow, Tooltip,
} from '@mui/material';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import TablePager from './TablePager';
import {
  parsePredictionExcel,
  type ParseResult, type ParsedPrediction, type PlatformOption, type PreviewDuplicate, type PreviewFailure,
} from '@/lib/predictionExcel';

type Props = {
  open: boolean;
  onClose: () => void;
  options: PlatformOption[];
  onImported: () => void;
};

type ImportStat = { ok: boolean; total: number; written: number; skipped: number; errors: string[]; batch: string };

const TABLE_SX = {
  '& th': {
    position: 'sticky', top: 0, zIndex: 2, background: '#f3f6fa',
    whiteSpace: 'nowrap', fontSize: 12.5, boxShadow: 'inset 0 -1px 0 #e5e9ef',
  },
  '& td': { fontSize: 12.5 },
} as const;

// 三个 tab 的数据区统一高度，避免切换时弹窗内容忽高忽低
const TABLE_AREA_H = 'clamp(240px, 36vh, 460px)';

// 与录入列表一致：其它预测里的 4肖/2肖 展示为「杀4肖 / 杀2肖」
const typeText = (r: { sourceSheet: string; predictType: string }) =>
  r.sourceSheet === '其它预测' && (r.predictType === '4肖' || r.predictType === '2肖') ? `杀${r.predictType}` : r.predictType;

function ImportTable({ rows, start }: { rows: ParsedPrediction[]; start: number }) {
  return (
    <Table size="small" sx={{ minWidth: 940, ...TABLE_SX }}>
      <TableHead>
        <TableRow>
          <TableCell sx={{ width: 64 }}>序号</TableCell>
          <TableCell>日期</TableCell>
          <TableCell>期号</TableCell>
          <TableCell>来源Sheet</TableCell>
          <TableCell>平台</TableCell>
          <TableCell>栏目/帖子</TableCell>
          <TableCell>类型</TableCell>
          <TableCell>预测内容</TableCell>
          <TableCell>被杀</TableCell>
          <TableCell>平台匹配</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((r, i) => (
          <TableRow key={`${r.sourceSheet}-${r.sourceRow}-${r.drawDate}-${r.issueNumber}-${i}`} hover>
            <TableCell sx={{ whiteSpace: 'nowrap', color: '#8a94a3' }}>{start + i + 1}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.drawDate}</TableCell>
            <TableCell>{r.issueNumber}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.sourceSheet}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.platformName}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.channelName || '—'}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{typeText(r)}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.predictionContent}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.killedContent || '—'}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap', color: r.resolved ? '#2e6b12' : '#9a6a00' }}>
              {r.resolved ? `已匹配${r.platformId ? `（ID ${r.platformId}）` : ''}` : '待服务端'}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function DuplicateTable({ rows, start }: { rows: PreviewDuplicate[]; start: number }) {
  return (
    <Table size="small" sx={{ minWidth: 1180, ...TABLE_SX }}>
      <TableHead>
        <TableRow>
          <TableCell sx={{ width: 64 }}>序号</TableCell>
          <TableCell>来源Sheet</TableCell>
          <TableCell>Excel行</TableCell>
          <TableCell>日期</TableCell>
          <TableCell>期号</TableCell>
          <TableCell>平台</TableCell>
          <TableCell>栏目/帖子</TableCell>
          <TableCell>类型</TableCell>
          <TableCell>预测内容</TableCell>
          <TableCell>被杀</TableCell>
          <TableCell>重复于</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((r, i) => (
          <TableRow key={`${r.sheet}-${r.row}-${r.date}-${r.issue}-${i}`} hover>
            <TableCell sx={{ whiteSpace: 'nowrap', color: '#8a94a3' }}>{start + i + 1}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.sheet}</TableCell>
            <TableCell>{r.row}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.date}</TableCell>
            <TableCell>{r.issue}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.platform}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.channel || '—'}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{typeText({ sourceSheet: r.sheet, predictType: r.predictType })}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.content}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.killed || '—'}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap', color: '#9a6a00' }}>{r.keptSheet} 第{r.keptRow}行</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function FailureTable({ rows, start }: { rows: PreviewFailure[]; start: number }) {
  return (
    <Table size="small" sx={{ minWidth: 1180, ...TABLE_SX }}>
      <TableHead>
        <TableRow>
          <TableCell sx={{ width: 64 }}>序号</TableCell>
          <TableCell sx={{ whiteSpace: 'nowrap' }}>日期</TableCell>
          <TableCell sx={{ whiteSpace: 'nowrap' }}>期号</TableCell>
          <TableCell>来源Sheet</TableCell>
          <TableCell>Excel行</TableCell>
          <TableCell>平台</TableCell>
          <TableCell>栏目/帖子</TableCell>
          <TableCell>类型</TableCell>
          <TableCell>预测内容</TableCell>
          <TableCell sx={{ minWidth: 220 }}>失败原因</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((r, i) => (
          <TableRow key={`${r.sheet}-${r.row}-${r.platform}-${r.channel ?? ''}-${i}`} hover>
            <TableCell sx={{ whiteSpace: 'nowrap', color: '#8a94a3' }}>{start + i + 1}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.date || '—'}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.issue || '—'}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.sheet}</TableCell>
            <TableCell>{r.row}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.platform}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.channel || '—'}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.type ? typeText({ sourceSheet: r.sheet, predictType: r.type }) : '—'}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.content}</TableCell>
            <TableCell sx={{ whiteSpace: 'normal', minWidth: 220, color: '#a1262b' }}>{r.reason}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function PredictionExcelImport({ open, onClose, options, onImported }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [parseErr, setParseErr] = useState('');
  const [importing, setImporting] = useState(false);
  const [stat, setStat] = useState<ImportStat | null>(null);
  const [importErr, setImportErr] = useState('');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(20);
  const [tab, setTab] = useState<'import' | 'dup' | 'fail'>('import');
  const [drag, setDrag] = useState(false);
  const dragDepth = useRef(0);

  useEffect(() => {
    if (open) return;
    setFileName(''); setParsed(null); setParseErr(''); setStat(null); setImportErr(''); setParsing(false); setImporting(false);
    setPage(0); setRowsPerPage(20); setTab('import'); setDrag(false); dragDepth.current = 0;
  }, [open]);

  async function parseFile(f: File) {
    if (!/\.xlsx$/i.test(f.name)) { setParseErr('请选择 .xlsx 文件'); return; }
    if (f.size > 10 * 1024 * 1024) { setParseErr('文件超过 10MB，请拆分后再导入'); return; }
    setFileName(f.name); setParsing(true); setParseErr(''); setParsed(null); setStat(null); setImportErr(''); setPage(0); setTab('import');
    setDrag(false); dragDepth.current = 0;
    try {
      const buf = await f.arrayBuffer();
      const r = await parsePredictionExcel(buf, f.name, options);
      setParsed(r);
      // 有重复/失败明细时由下方三个 tab 展示，不再用红色解析错误覆盖
      if (!r.records.length && !r.duplicateDetails.length && !r.failures.length) setParseErr(r.errors[0] ?? '没有解析到可导入的记录');
    } catch (err: any) {
      setParseErr(`解析失败：${err?.message ?? err}`);
    } finally {
      setParsing(false);
    }
  }

  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) void parseFile(f);
  }

  function onDragEnter(e: React.DragEvent) {
    e.preventDefault();
    if (parsing) return;
    dragDepth.current += 1;
    setDrag(true);
  }
  function onDragOver(e: React.DragEvent) {
    e.preventDefault();
    if (!parsing) e.dataTransfer.dropEffect = 'copy';
  }
  function onDragLeave(e: React.DragEvent) {
    e.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (!dragDepth.current) setDrag(false);
  }
  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    dragDepth.current = 0;
    setDrag(false);
    if (parsing) return;
    const f = e.dataTransfer.files?.[0];
    if (f) void parseFile(f);
  }

  async function doImport() {
    if (!parsed?.records.length) return;
    setImporting(true); setImportErr(''); setStat(null);
    try {
      const records = parsed.records.map((r) => ({
        drawDate: r.drawDate, issueNumber: r.issueNumber, platformName: r.platformName, channelName: r.channelName,
        channelUrlName: r.channelUrlName, sourceSheet: r.sourceSheet, predictType: r.predictType, predictionContent: r.predictionContent,
        killedContent: r.killedContent, sourceHit: r.sourceHit, urlDisplay: r.urlDisplay, urlTarget: r.urlTarget,
        remark: r.remark, sourceFile: r.sourceFile, sourceRow: r.sourceRow,
      }));
      const res = await fetch('/api/admin/predictions/import', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ records, fileName }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.status === 401) { window.location.replace('/login'); return; }
      if (!res.ok) throw new Error(d?.error || `HTTP ${res.status}`);
      setStat(d);
      onImported();
    } catch (e: any) {
      setImportErr(e?.message || String(e));
    } finally {
      setImporting(false);
    }
  }

  const importRows = parsed?.records ?? [];
  const duplicateRows = parsed?.duplicateDetails ?? [];
  const failureRows = parsed?.failures ?? [];
  const activeRows = tab === 'import' ? importRows : tab === 'dup' ? duplicateRows : failureRows;
  const totalRows = activeRows.length;
  const pageCount = Math.max(1, Math.ceil(totalRows / rowsPerPage));
  const safePage = Math.min(page, pageCount - 1);
  const start = safePage * rowsPerPage;
  const canImport = !!parsed?.records.length && !importing && !stat;
  const emptyText = tab === 'import' ? '没有可导入的数据' : tab === 'dup' ? '没有重复数据' : '没有导入失败的数据';

  return (
    <Dialog
      open={open}
      onClose={() => !importing && onClose()}
      fullWidth
      maxWidth={false}
      slotProps={{
        paper: {
          sx: {
            width: { xs: '100vw', sm: 'min(1180px, 94vw)' },
            height: { xs: '100dvh', sm: 'min(84vh, 900px)' },
            maxHeight: { xs: '100dvh', sm: 'calc(100vh - 64px)' },
            m: { xs: 0 },
            display: 'flex',
            flexDirection: 'column',
            borderRadius: { xs: 0, sm: '14px' },
          },
        },
      }}
    >
      <DialogTitle sx={{ fontSize: 16, pb: 1 }}>
        Excel 导入预测数据
        <Tooltip
          placement="bottom-start"
          slotProps={{
            tooltip: {
              sx: {
                maxWidth: 580, maxHeight: '72vh', overflowY: 'auto', p: 1.5,
                bgcolor: '#fff', color: '#3b4656', border: '1px solid #e5e9ef',
                boxShadow: '0 10px 28px rgba(47,58,74,.18)', borderRadius: '10px', fontSize: 12,
              },
            },
          }}
          title={
            <div style={{ lineHeight: 1.72 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#2f3a4a', marginBottom: 4 }}>Excel 导入说明</div>
              <div style={{ color: '#5b6673', marginBottom: 6 }}>
                一句话：能识别的会导入；文件内重复只保留第一条；数据库已有的会更新。
              </div>

              <div style={{ fontWeight: 700, color: '#3f6fb0', marginTop: 4 }}>1. 支持哪些文件</div>
              <div>最多 5 个 sheet：9肖-精选版、9肖-普通版01、9肖-普通版02、4肖6肖7肖、其它预测。</div>
              <div>表头格式见录入页 tab 栏末尾的帮助图标；每个平台通常占 3 列，波色占 4 列。</div>

              <div style={{ fontWeight: 700, color: '#3f6fb0', marginTop: 6 }}>2. 三个 tab 分别是什么</div>
              <div>· 支持导入：格式正确、会写入数据库的数据。</div>
              <div>· 跳过数据：同一个文件里重复的数据，只保留第一条，其余不导入。</div>
              <div>· 导入失败：内容不完整或格式不对的数据，可在“失败原因”里看具体问题。</div>

              <div style={{ fontWeight: 700, color: '#3f6fb0', marginTop: 6 }}>3. 怎样算重复</div>
              <div>同一天、同一期、同一平台、同一栏目/帖子，视为同一条记录。</div>
              <div>· 文件内重复：保留先出现的那条，后面的进“跳过数据”。</div>
              <div>· 数据库已有：更新原记录，不会新增重复行；以前删除过的会恢复。</div>
              <div>· 来源 Sheet 不参与判重：平台从 A sheet 移到 B sheet，仍算同一条，导入后来源会更新。</div>

              <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid #eef1f5', color: '#8a94a3', fontSize: 11.5, lineHeight: 1.8 }}>
                <div style={{ fontWeight: 700, color: '#3f6fb0', fontSize: 12, marginBottom: 2 }}>预览表字段对应</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'auto auto', gap: '1px 18px' }}>
                  <span>日期</span><span>draw_date</span>
                  <span>期号</span><span>issue_number</span>
                  <span>来源Sheet</span><span>source_sheet</span>
                  <span>平台</span><span>platform_name</span>
                  <span>栏目/帖子</span><span>channel_name</span>
                  <span>类型</span><span>predict_type</span>
                  <span>预测内容</span><span>prediction_content</span>
                  <span>被杀</span><span>killed_content</span>
                  <span>Excel行</span><span>source_row</span>
                  <span>平台匹配</span><span>platform_id</span>
                </div>
                <div style={{ marginTop: 4 }}>序号、重复于、失败原因是预览提示列，不对应数据库字段。</div>
              </div>
            </div>
          }
        >
          <span
            role="button"
            tabIndex={0}
            aria-label="查看 Excel 导入说明"
            style={{ display: 'inline-flex', alignItems: 'center', marginLeft: 6, color: '#4f7fc0', cursor: 'help', verticalAlign: 'middle' }}
          >
            <InfoOutlined sx={{ fontSize: 17 }} />
          </span>
        </Tooltip>
      </DialogTitle>
      <DialogContent sx={{ pt: '0 !important', flex: 1, minHeight: 0, overflow: 'auto', ...(!parsed ? { display: 'flex', flexDirection: 'column' } : {}) }}>
        <input ref={fileRef} type="file" accept=".xlsx" style={{ display: 'none' }} onChange={pick} />

        {parseErr && <Alert severity="error" sx={{ mb: 1.5, py: 0.25, fontSize: 12.5 }}>{parseErr}</Alert>}

        {!parsed ? (
          <div className="excel-drop-wrap">
            <div
              className={`excel-drop${drag ? ' drag' : ''}${parsing ? ' busy' : ''}`}
              role="button"
              tabIndex={0}
              aria-label="选择或拖拽 Excel 文件"
              onClick={() => { if (!parsing) fileRef.current?.click(); }}
              onKeyDown={(e) => {
                if (!parsing && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); fileRef.current?.click(); }
              }}
              onDragEnter={onDragEnter}
              onDragOver={onDragOver}
              onDragLeave={onDragLeave}
              onDrop={onDrop}
            >
              <div className="excel-drop-icon">
                {parsing ? <CircularProgress size={32} /> : <UploadFileIcon sx={{ fontSize: 38 }} />}
              </div>
              <div className="excel-drop-title">
                {parsing ? '正在解析 Excel…' : drag ? '松开鼠标即可导入' : '点击选择或拖拽 Excel 文件到这里'}
              </div>
              <div className="excel-drop-sub">{fileName || '支持 .xlsx 格式，单个文件不超过 10MB'}</div>
              <div className="excel-drop-hint">最多 5 个 sheet：9肖-精选版、9肖-普通版01、9肖-普通版02、4肖6肖7肖、其它预测</div>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
            <Button size="small" variant="outlined" startIcon={<UploadFileIcon />} onClick={() => fileRef.current?.click()} disabled={parsing || importing}>
              重新选择 Excel 文件
            </Button>
            {fileName && <span style={{ fontSize: 12.5, color: '#6b7788' }}>{fileName}</span>}
          </div>
        )}

        {parsed && (
          <>
            <Alert severity={parsed.records.length ? 'info' : 'warning'} sx={{ mb: 1.5, py: 0.25, fontSize: 12.5 }}>
              共解析 {parsed.totalRows} 行：可导入 <b>{parsed.records.length}</b> 条，跳过数据 <b>{parsed.duplicateDetails.length}</b> 条，导入失败 <b>{parsed.failures.length}</b> 条
              {parsed.unresolved.length > 0 && <>；{parsed.unresolved.length} 个平台未在选项里匹配，服务端会再匹配</>}
            </Alert>

            {parsed.ignoredSheets.length > 0 && (
              <Alert severity="warning" sx={{ mb: 1.5, py: 0.25, fontSize: 12.5 }}>
                已忽略不认识的 sheet：{parsed.ignoredSheets.join('、')}
              </Alert>
            )}

            {parsed.sheetStats.length > 0 && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                {parsed.sheetStats.map((s) => (
                  <span
                    key={s.sheet}
                    style={{
                      display: 'inline-flex', alignItems: 'stretch', whiteSpace: 'nowrap',
                      fontSize: 12, lineHeight: '26px', borderRadius: 8, overflow: 'hidden',
                      border: '1px solid #e5e9ef', background: '#fff',
                    }}
                  >
                    <span style={{ padding: '0 10px', background: '#f3f6fa', color: '#3b4656', fontWeight: 600 }}>{s.sheet}</span>
                    <span style={{ padding: '0 10px', color: '#2e7d32', fontWeight: 600 }}>有效 {s.valid}</span>
                    <span style={{ padding: '0 10px', color: '#c62828', fontWeight: 600, borderLeft: '1px solid #eef1f5' }}>失败 {s.skipped}</span>
                  </span>
                ))}
              </div>
            )}

            {parsed.unresolved.length > 0 && (
              <Alert severity="warning" sx={{ mb: 1.5, py: 0.25, fontSize: 12.5 }}>
                未匹配平台：{parsed.unresolved.slice(0, 12).join('、')}{parsed.unresolved.length > 12 ? ' …' : ''}
              </Alert>
            )}

            <div style={{ display: 'flex', gap: 2, borderBottom: '1px solid #e5e9ef', marginBottom: 10 }}>
              {[
                { key: 'import' as const, label: '支持导入', n: parsed.records.length },
                { key: 'dup' as const, label: '跳过数据', n: parsed.duplicateDetails.length },
                { key: 'fail' as const, label: '导入失败', n: parsed.failures.length },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => { setTab(t.key); setPage(0); }}
                  style={{
                    padding: '6px 14px', border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13,
                    color: tab === t.key ? '#3f6fb0' : '#6b7788',
                    fontWeight: tab === t.key ? 600 : 400,
                    borderBottom: `2px solid ${tab === t.key ? '#4f7fc0' : 'transparent'}`,
                    marginBottom: -1,
                  }}
                >
                  {t.label}（{t.n}）
                </button>
              ))}
            </div>

            {activeRows.length === 0 ? (
              <div style={{ height: TABLE_AREA_H, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #e5e9ef', borderRadius: 8, color: '#8a94a3', fontSize: 12.5 }}>
                {emptyText}
              </div>
            ) : (
              <div style={{ border: '1px solid #e5e9ef', borderRadius: 8, overflow: 'hidden' }}>
                <div style={{ overflow: 'auto', height: TABLE_AREA_H }}>
                  {tab === 'import' && <ImportTable rows={importRows.slice(start, start + rowsPerPage)} start={start} />}
                  {tab === 'dup' && <DuplicateTable rows={duplicateRows.slice(start, start + rowsPerPage)} start={start} />}
                  {tab === 'fail' && <FailureTable rows={failureRows.slice(start, start + rowsPerPage)} start={start} />}
                </div>
                <TablePager
                  total={totalRows}
                  page={safePage}
                  pageSize={rowsPerPage}
                  onChange={(p, size) => { setPage(p); if (size !== rowsPerPage) setRowsPerPage(size); }}
                />
              </div>
            )}

            {stat && (
              <Alert severity={stat.skipped || stat.errors.length ? 'warning' : 'success'} sx={{ mt: 1.5, py: 0.25, fontSize: 12.5 }}>
                导入完成：写入 <b>{stat.written}</b> 条（新增或更新），跳过 <b>{stat.skipped}</b> 条
                {stat.errors.length > 0 && <>；错误 <b>{stat.errors.length}</b> 条</>}。批次：{stat.batch}
                {stat.errors.length > 0 && (
                  <details style={{ marginTop: 4 }}>
                    <summary style={{ cursor: 'pointer' }}>查看错误</summary>
                    <ul style={{ margin: '4px 0 0', paddingLeft: 18, lineHeight: 1.6 }}>{stat.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
                  </details>
                )}
              </Alert>
            )}
            {importErr && <Alert severity="error" sx={{ mt: 1.5, py: 0.25, fontSize: 12.5 }}>{importErr}</Alert>}
          </>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2, pt: 1 }}>
        <Button size="small" onClick={onClose} disabled={importing}>取消</Button>
        <Button size="small" variant="contained" onClick={doImport} disabled={!canImport}>
          {importing ? '导入中…' : stat ? '已导入' : `确认导入（${parsed?.records.length ?? 0} 条）`}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
