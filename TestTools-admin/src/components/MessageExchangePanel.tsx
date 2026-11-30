// DNS / DHCP 的两栏调试面板（design.md §5.4.4）：左栏 = 发送的请求报文，右栏 = 收到的响应报文。
// 左栏：「编辑」表单 + 「报文预览」（按表单实时编码出将要发出的报文）；右栏：「解析视图」+「原始报文」。
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useCreate, useNotify, useTranslate } from 'react-admin';
import {
  Alert, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, Paper, Stack, Tab, Table,
  TableBody, TableCell, TableHead, TableRow, Tabs, TextField, Typography,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import { apiPost } from '../services/protocolTestingApi.ts';

export type MessageProtocol = 'Dns' | 'Dhcp';

interface Reply { from: string; hex: string; size: number; decoded: any }
interface ExchangeResult {
  protocol: string; success: boolean; error?: string; durationMs: number; summary: string; transport: string;
  requestHex: string; requestDecoded: any; replies: Reply[];
}

export interface AssertionRow { type: string; path?: string; operator: string; expectedValue: string }
export interface ExtractRow { variableName: string; source: string; path: string }
export interface MessageCasePayload { spec: any; assertions: AssertionRow[]; extractRules: ExtractRow[] }

const ASSERT_TYPES: Record<MessageProtocol, string[]> = {
  Dns: ['Rcode', 'AnswerCount', 'AnswerValue', 'Flag', 'Duration'],
  Dhcp: ['ReplyType', 'ReplyCount', 'Yiaddr', 'OptionValue', 'Duration'],
};
const OPERATORS = ['Equals', 'NotEquals', 'Contains', 'NotContains', 'Regex', 'LessThanOrEqual', 'GreaterThanOrEqual'];
// 需要 Path 的断言类型及其占位提示
const PATH_HINT: Record<string, string> = { AnswerValue: 'A / AAAA / MX (optional)', Flag: 'AA / TC / RD / RA / AD / CD', OptionValue: '3 / 6 / 54 ...' };

export const emptyDns = () => ({
  server: '8.8.8.8', port: 53, transport: 'udp', name: 'example.com', type: 'A', class: 'IN',
  rd: true, edns: false, dnssec: false, id: null as number | null, timeoutMs: 5000, fallbackToTcp: true,
});

export const emptyDhcp = () => ({
  messageType: 'Discover', target: '', serverPort: 67, localAddress: '', clientPort: 68, clientMac: '02:00:00:00:00:01',
  xid: null as number | null, broadcastFlag: true, ciaddr: '0.0.0.0', giaddr: '0.0.0.0',
  options: [{ code: 55, format: 'u8list', value: '1,3,6,15,28,51' }] as { code: number; format: string; value: string }[],
  timeoutMs: 5000, collectMs: 500, allowLeaseChange: false,
});

const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'SOA', 'PTR', 'SRV', 'CAA', 'DS', 'DNSKEY', 'ANY'];
const DHCP_TYPES = ['Discover', 'Request', 'Inform', 'Release', 'Decline'];
const OPTION_FORMATS = ['ip', 'ips', 'string', 'u8', 'u16', 'u32', 'u8list', 'hex'];

/** 十六进制 + ASCII 对照 */
export const hexDump = (hex: string): string => {
  const bytes = hex.match(/.{1,2}/g) || [];
  const rows: string[] = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const chunk = bytes.slice(i, i + 16);
    const left = chunk.map((b) => b.toLowerCase()).join(' ').padEnd(47, ' ');
    const ascii = chunk.map((b) => { const c = parseInt(b, 16); return c >= 32 && c < 127 ? String.fromCharCode(c) : '.'; }).join('');
    rows.push(`${i.toString(16).padStart(4, '0')}  ${left}  ${ascii}`);
  }
  return rows.join('\n');
};

const AssertionsEditor: React.FC<{
  protocol: MessageProtocol; rows: AssertionRow[]; setRows: (r: AssertionRow[]) => void;
  extracts: ExtractRow[]; setExtracts: (r: ExtractRow[]) => void;
}> = ({ protocol, rows, setRows, extracts, setExtracts }) => {
  const t = useTranslate();
  const setRow = (i: number, patch: Partial<AssertionRow>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const setEx = (i: number, patch: Partial<ExtractRow>) => setExtracts(extracts.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  return (
    <Stack spacing={3}>
      <Box>
        <Stack direction="row" alignItems="center" justifyContent="space-between" mb={1}>
          <Typography variant="subtitle2" fontWeight={700}>{t('api.msg.assertions')}</Typography>
          <Button size="small" onClick={() => setRows([...rows, { type: ASSERT_TYPES[protocol][0], path: '', operator: 'Equals', expectedValue: '' }])}>{t('api.msg.addAssertion')}</Button>
        </Stack>
        {rows.length === 0 && <Typography variant="body2" color="text.secondary">{t('api.msg.noAssertions')}</Typography>}
        {rows.map((r, i) => (
          <Stack key={i} direction="row" spacing={1} mb={1} alignItems="center">
            <TextField size="small" select sx={{ width: 140 }} value={r.type} onChange={(e) => setRow(i, { type: e.target.value })}>
              {ASSERT_TYPES[protocol].map((x) => <MenuItem key={x} value={x}>{x}</MenuItem>)}
            </TextField>
            <TextField size="small" sx={{ width: 150 }} disabled={!PATH_HINT[r.type]} placeholder={PATH_HINT[r.type] || ''} value={r.path || ''} onChange={(e) => setRow(i, { path: e.target.value })} />
            <TextField size="small" select sx={{ width: 150 }} value={r.operator} onChange={(e) => setRow(i, { operator: e.target.value })}>
              {OPERATORS.map((x) => <MenuItem key={x} value={x}>{x}</MenuItem>)}
            </TextField>
            <TextField size="small" sx={{ flex: 1 }} value={r.expectedValue} onChange={(e) => setRow(i, { expectedValue: e.target.value })} />
            <IconButton size="small" onClick={() => setRows(rows.filter((_, k) => k !== i))}><DeleteIcon fontSize="small" /></IconButton>
          </Stack>
        ))}
      </Box>
      <Box>
        <Stack direction="row" alignItems="center" justifyContent="space-between" mb={1}>
          <Typography variant="subtitle2" fontWeight={700}>{t('api.msg.extracts')}</Typography>
          <Button size="small" onClick={() => setExtracts([...extracts, { variableName: '', source: protocol, path: protocol === 'Dns' ? 'answer[0]' : 'yiaddr' }])}>{t('api.msg.addExtract')}</Button>
        </Stack>
        {extracts.map((r, i) => (
          <Stack key={i} direction="row" spacing={1} mb={1} alignItems="flex-start">
            <TextField size="small" sx={{ width: 180 }} label={t('api.msg.variable')} value={r.variableName} onChange={(e) => setEx(i, { variableName: e.target.value })} />
            <TextField size="small" sx={{ flex: 1 }} label={t('api.msg.path')} value={r.path} onChange={(e) => setEx(i, { path: e.target.value })}
              helperText={protocol === 'Dns' ? 'answer[0] | answer:A | rcode' : 'yiaddr | type | option:54'} />
            <IconButton size="small" onClick={() => setExtracts(extracts.filter((_, k) => k !== i))}><DeleteIcon fontSize="small" /></IconButton>
          </Stack>
        ))}
      </Box>
    </Stack>
  );
};

const mono = { fontFamily: 'Consolas, "Courier New", monospace', fontSize: 12.5 };

// ---------------------------------------------------------------- 左栏表单

const DnsForm: React.FC<{ v: any; set: (v: any) => void }> = ({ v, set }) => {
  const t = useTranslate();
  const up = (patch: any) => set({ ...v, ...patch });
  const num = (s: string) => (s === '' ? null : Number(s));
  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1.5}>
        <TextField size="small" sx={{ flex: 1 }} label={t('api.msg.dns.server')} value={v.server} onChange={(e) => up({ server: e.target.value })} />
        <TextField size="small" sx={{ width: 90 }} label={t('api.msg.port')} type="number" value={v.port} onChange={(e) => up({ port: Number(e.target.value) })} />
        <TextField size="small" sx={{ width: 110 }} select label={t('api.msg.dns.transport')} value={v.transport} onChange={(e) => up({ transport: e.target.value })}>
          <MenuItem value="udp">UDP</MenuItem><MenuItem value="tcp">TCP</MenuItem>
        </TextField>
      </Stack>
      <TextField size="small" label={t('api.msg.dns.name')} value={v.name} onChange={(e) => up({ name: e.target.value })} />
      <Stack direction="row" spacing={1.5}>
        <TextField size="small" sx={{ flex: 1 }} select label={t('api.msg.dns.type')} value={v.type} onChange={(e) => up({ type: e.target.value })}>
          {DNS_TYPES.map((x) => <MenuItem key={x} value={x}>{x}</MenuItem>)}
        </TextField>
        <TextField size="small" sx={{ width: 100 }} select label={t('api.msg.dns.class')} value={v.class} onChange={(e) => up({ class: e.target.value })}>
          {['IN', 'CH', 'HS'].map((x) => <MenuItem key={x} value={x}>{x}</MenuItem>)}
        </TextField>
        <TextField size="small" sx={{ width: 150 }} type="number" label={t('api.msg.dns.id')} InputLabelProps={{ shrink: true }} placeholder={t('api.msg.random')}
          value={v.id ?? ''} onChange={(e) => up({ id: num(e.target.value) })} />
      </Stack>
      <Box>
        <FormControlLabel control={<Checkbox size="small" checked={v.rd} onChange={(e) => up({ rd: e.target.checked })} />} label={t('api.msg.dns.rd')} />
        <FormControlLabel control={<Checkbox size="small" checked={v.edns} onChange={(e) => up({ edns: e.target.checked, dnssec: e.target.checked ? v.dnssec : false })} />} label="EDNS" />
        <FormControlLabel control={<Checkbox size="small" disabled={!v.edns} checked={v.dnssec} onChange={(e) => up({ dnssec: e.target.checked })} />} label="DO (DNSSEC)" />
        <FormControlLabel control={<Checkbox size="small" checked={v.fallbackToTcp} onChange={(e) => up({ fallbackToTcp: e.target.checked })} />} label={t('api.msg.dns.fallbackTcp')} />
      </Box>
      <TextField size="small" sx={{ width: 160 }} type="number" label={t('api.msg.timeout')} value={v.timeoutMs} onChange={(e) => up({ timeoutMs: Number(e.target.value) })} />
    </Stack>
  );
};

const DhcpForm: React.FC<{ v: any; set: (v: any) => void }> = ({ v, set }) => {
  const t = useTranslate();
  const up = (patch: any) => set({ ...v, ...patch });
  const num = (s: string) => (s === '' ? null : Number(s));
  const leaseChanging = ['Request', 'Release', 'Decline'].includes(v.messageType);
  const setOpt = (i: number, patch: any) => up({ options: v.options.map((o: any, k: number) => (k === i ? { ...o, ...patch } : o)) });
  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1.5}>
        <TextField size="small" sx={{ width: 150 }} select label={t('api.msg.dhcp.messageType')} value={v.messageType}
          onChange={(e) => up({ messageType: e.target.value, allowLeaseChange: false })}>
          {DHCP_TYPES.map((x) => <MenuItem key={x} value={x}>{x}</MenuItem>)}
        </TextField>
        <TextField size="small" sx={{ flex: 1 }} label={t('api.msg.dhcp.target')} InputLabelProps={{ shrink: true }} placeholder={t('api.msg.dhcp.broadcast')} value={v.target} onChange={(e) => up({ target: e.target.value })} />
        <TextField size="small" sx={{ width: 90 }} type="number" label={t('api.msg.port')} value={v.serverPort} onChange={(e) => up({ serverPort: Number(e.target.value) })} />
      </Stack>
      <Stack direction="row" spacing={1.5}>
        <TextField size="small" sx={{ flex: 1 }} label={t('api.msg.dhcp.clientMac')} value={v.clientMac} onChange={(e) => up({ clientMac: e.target.value })} />
        <TextField size="small" sx={{ width: 150 }} type="number" label="xid" InputLabelProps={{ shrink: true }} placeholder={t('api.msg.random')} value={v.xid ?? ''} onChange={(e) => up({ xid: num(e.target.value) })} />
      </Stack>
      <Stack direction="row" spacing={1.5}>
        <TextField size="small" sx={{ flex: 1 }} label="ciaddr" value={v.ciaddr} onChange={(e) => up({ ciaddr: e.target.value })} />
        <TextField size="small" sx={{ flex: 1 }} label="giaddr" value={v.giaddr} onChange={(e) => up({ giaddr: e.target.value })} />
        <TextField size="small" sx={{ flex: 1 }} label={t('api.msg.dhcp.localAddress')} value={v.localAddress} onChange={(e) => up({ localAddress: e.target.value })} />
      </Stack>
      <Box>
        <FormControlLabel control={<Checkbox size="small" checked={v.broadcastFlag} onChange={(e) => up({ broadcastFlag: e.target.checked })} />} label={t('api.msg.dhcp.broadcastFlag')} />
      </Box>

      <Box>
        <Stack direction="row" alignItems="center" justifyContent="space-between" mb={0.5}>
          <Typography variant="subtitle2" fontWeight={700}>{t('api.msg.dhcp.options')}</Typography>
          <Button size="small" onClick={() => up({ options: [...v.options, { code: 12, format: 'string', value: '' }] })}>{t('api.msg.dhcp.addOption')}</Button>
        </Stack>
        {v.options.map((o: any, i: number) => (
          <Stack key={i} direction="row" spacing={1} mb={1} alignItems="center">
            <TextField size="small" sx={{ width: 80 }} type="number" label={t('api.msg.dhcp.code')} value={o.code} onChange={(e) => setOpt(i, { code: Number(e.target.value) })} />
            <TextField size="small" sx={{ width: 110 }} select label={t('api.msg.dhcp.format')} value={o.format} onChange={(e) => setOpt(i, { format: e.target.value })}>
              {OPTION_FORMATS.map((x) => <MenuItem key={x} value={x}>{x}</MenuItem>)}
            </TextField>
            <TextField size="small" sx={{ flex: 1 }} label={t('api.msg.dhcp.value')} value={o.value} onChange={(e) => setOpt(i, { value: e.target.value })} />
            <IconButton size="small" onClick={() => up({ options: v.options.filter((_: any, k: number) => k !== i) })}><DeleteIcon fontSize="small" /></IconButton>
          </Stack>
        ))}
        <Typography variant="caption" color="text.secondary">{t('api.msg.dhcp.option53Hint')}</Typography>
      </Box>

      <Stack direction="row" spacing={1.5}>
        <TextField size="small" sx={{ width: 150 }} type="number" label={t('api.msg.timeout')} value={v.timeoutMs} onChange={(e) => up({ timeoutMs: Number(e.target.value) })} />
        <TextField size="small" sx={{ width: 170 }} type="number" label={t('api.msg.dhcp.collectMs')} value={v.collectMs} onChange={(e) => up({ collectMs: Number(e.target.value) })} />
      </Stack>
      {leaseChanging && (
        <Alert severity="warning" sx={{ alignItems: 'center' }}>
          {t('api.msg.dhcp.leaseWarning', { type: v.messageType })}
          <FormControlLabel sx={{ ml: 1 }} control={<Checkbox size="small" checked={v.allowLeaseChange} onChange={(e) => up({ allowLeaseChange: e.target.checked })} />} label={t('api.msg.dhcp.allowLeaseChange')} />
        </Alert>
      )}
    </Stack>
  );
};

// ---------------------------------------------------------------- 解析视图

const Kv: React.FC<{ k: string; v: React.ReactNode }> = ({ k, v }) => (
  <TableRow><TableCell sx={{ width: 150, color: 'text.secondary', py: 0.5 }}>{k}</TableCell><TableCell sx={{ ...mono, py: 0.5 }}>{v}</TableCell></TableRow>
);

const DnsRecords: React.FC<{ title: string; rows: any[] }> = ({ title, rows }) => (
  rows?.length ? (
    <Box mb={1.5}>
      <Typography variant="subtitle2" fontWeight={700}>{title} ({rows.length})</Typography>
      <Table size="small">
        <TableHead><TableRow><TableCell>Name</TableCell><TableCell>Type</TableCell><TableCell>Class</TableCell><TableCell>TTL</TableCell><TableCell>Data</TableCell></TableRow></TableHead>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={i}><TableCell sx={mono}>{r.name}</TableCell><TableCell>{r.type}</TableCell><TableCell>{r.class}</TableCell><TableCell>{r.ttl}</TableCell><TableCell sx={{ ...mono, wordBreak: 'break-all' }}>{r.data}</TableCell></TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  ) : null
);

export const DnsDecoded: React.FC<{ m: any }> = ({ m }) => {
  const t = useTranslate();
  if (!m) return null;
  const flag = (on: boolean, name: string) => <Chip key={name} size="small" label={name} color={on ? 'primary' : 'default'} variant={on ? 'filled' : 'outlined'} sx={{ mr: 0.5 }} />;
  return (
    <Box>
      {m.error && <Alert severity="warning" sx={{ mb: 1 }}>{t('api.msg.partialDecode', { error: m.error })}</Alert>}
      <Table size="small" sx={{ mb: 1.5 }}><TableBody>
        <Kv k="ID" v={m.id} />
        <Kv k="Flags" v={<>{flag(m.qr, 'QR')}{flag(m.aa, 'AA')}{flag(m.tc, 'TC')}{flag(m.rd, 'RD')}{flag(m.ra, 'RA')}{flag(m.ad, 'AD')}{flag(m.cd, 'CD')}</>} />
        <Kv k="OPCODE" v={m.opcode} />
        <Kv k="RCODE" v={`${m.rcodeName} (${m.rcode})`} />
      </TableBody></Table>
      {m.questions?.length > 0 && (
        <Box mb={1.5}>
          <Typography variant="subtitle2" fontWeight={700}>Question ({m.questions.length})</Typography>
          {m.questions.map((q: any, i: number) => <Typography key={i} sx={mono}>{q.name}  {q.class}  {q.type}</Typography>)}
        </Box>
      )}
      <DnsRecords title="Answer" rows={m.answers} />
      <DnsRecords title="Authority" rows={m.authority} />
      <DnsRecords title="Additional" rows={m.additional} />
    </Box>
  );
};

export const DhcpDecoded: React.FC<{ m: any }> = ({ m }) => {
  const t = useTranslate();
  if (!m) return null;
  return (
    <Box>
      {m.error && <Alert severity="warning" sx={{ mb: 1 }}>{t('api.msg.partialDecode', { error: m.error })}</Alert>}
      <Table size="small" sx={{ mb: 1.5 }}><TableBody>
        <Kv k="Message type" v={m.messageType || '—'} />
        <Kv k="op / htype / hlen / hops" v={`${m.op} / ${m.htype} / ${m.hlen} / ${m.hops}`} />
        <Kv k="xid" v={`0x${Number(m.xid).toString(16).toUpperCase()}`} />
        <Kv k="flags" v={m.broadcastFlag ? 'BROADCAST' : 'unicast'} />
        <Kv k="ciaddr" v={m.ciaddr} /><Kv k="yiaddr" v={m.yiaddr} /><Kv k="siaddr" v={m.siaddr} /><Kv k="giaddr" v={m.giaddr} />
        <Kv k="chaddr" v={m.chaddr} />
      </TableBody></Table>
      <Typography variant="subtitle2" fontWeight={700}>{t('api.msg.dhcp.options')} ({m.options?.length || 0})</Typography>
      <Table size="small">
        <TableHead><TableRow><TableCell>#</TableCell><TableCell>Name</TableCell><TableCell>Value</TableCell></TableRow></TableHead>
        <TableBody>
          {(m.options || []).map((o: any, i: number) => (
            <TableRow key={i}><TableCell>{o.code}</TableCell><TableCell>{o.name}</TableCell><TableCell sx={{ ...mono, wordBreak: 'break-all' }}>{o.value}</TableCell></TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
};

const Decoded: React.FC<{ protocol: MessageProtocol; m: any }> = ({ protocol, m }) => (protocol === 'Dns' ? <DnsDecoded m={m} /> : <DhcpDecoded m={m} />);

const HexBlock: React.FC<{ hex: string }> = ({ hex }) => (
  <Box component="pre" sx={{ ...mono, m: 0, p: 1.5, bgcolor: '#0f172a', color: '#e2e8f0', borderRadius: 1, overflow: 'auto' }}>{hexDump(hex)}</Box>
);

// ---------------------------------------------------------------- 主面板

interface PanelProps {
  protocol: MessageProtocol;
  /** 编辑已有用例时的初始内容 */
  initial?: Partial<MessageCasePayload>;
  /** 传入则显示"保存"按钮并由调用方保存；不传则显示"保存为用例"（新建） */
  onSave?: (payload: MessageCasePayload) => Promise<void> | void;
}

const MessageExchangePanel: React.FC<PanelProps> = ({ protocol, initial, onSave }) => {
  const t = useTranslate();
  const notify = useNotify();
  const [create] = useCreate();
  const kind = protocol === 'Dns' ? 'dns' : 'dhcp';
  const [dns, setDns] = useState(() => ({ ...emptyDns(), ...(protocol === 'Dns' ? initial?.spec : {}) }));
  const [dhcp, setDhcp] = useState(() => ({ ...emptyDhcp(), ...(protocol === 'Dhcp' ? initial?.spec : {}) }));
  const [assertions, setAssertions] = useState<AssertionRow[]>(initial?.assertions || []);
  const [extracts, setExtracts] = useState<ExtractRow[]>(initial?.extractRules || []);
  const [outcomes, setOutcomes] = useState<any[]>([]);
  const [extracted, setExtracted] = useState<Record<string, string>>({});
  const [saveOpen, setSaveOpen] = useState(false);
  const [caseName, setCaseName] = useState('');
  const spec = protocol === 'Dns' ? dns : dhcp;

  const [leftTab, setLeftTab] = useState(0);
  const [rightTab, setRightTab] = useState(0);
  const [preview, setPreview] = useState<ExchangeResult | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [result, setResult] = useState<ExchangeResult | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [replyIndex, setReplyIndex] = useState(0);
  const [sending, setSending] = useState(false);

  // 切换协议时清空上一次的响应
  useEffect(() => { setResult(null); setSendError(null); setReplyIndex(0); setOutcomes([]); setExtracted({}); }, [protocol]);

  // 报文预览：表单变化后稍等再向后端编码，避免每次按键都请求
  const seq = useRef(0);
  const specKey = useMemo(() => JSON.stringify(spec), [spec]);
  useEffect(() => {
    const mine = ++seq.current;
    const timer = setTimeout(() => {
      apiPost(`/protocols/${kind}/preview`, spec)
        .then((r) => { if (mine === seq.current) { setPreview(r); setPreviewError(null); } })
        .catch((e) => { if (mine === seq.current) { setPreview(null); setPreviewError(e?.message || String(e)); } });
    }, 350);
    return () => clearTimeout(timer);
  }, [kind, specKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async () => {
    setSending(true); setSendError(null);
    try {
      const r = await apiPost(`/protocols/${kind}/run`, { spec, assertions, extractRules: extracts });
      setResult(r.result); setReplyIndex(0); setOutcomes(r.outcomes || []); setExtracted(r.extracted || {});
    } catch (e: any) {
      setResult(null); setSendError(e?.message || String(e));
    } finally { setSending(false); }
  };

  const reply = result?.replies?.[replyIndex];
  const payload = (): MessageCasePayload => ({ spec, assertions, extractRules: extracts });

  const saveAsCase = async () => {
    try {
      await create('testCases', {
        data: {
          name: caseName, protocol, requestSpec: JSON.stringify(spec), protocolRequestSnapshot: '{}',
          assertions: JSON.stringify(assertions), extractRules: JSON.stringify(extracts), tags: '',
        },
      }, { returnPromise: true });
      notify(t('api.msg.savedCase'), { type: 'success' });
      setSaveOpen(false); setCaseName('');
    } catch (e: any) { notify(e?.message || t('api.msg.saveFailed'), { type: 'error' }); }
  };

  return (
    <Box>
      <Stack direction="row" spacing={2} alignItems="center" mb={2}>
        <Button variant="contained" onClick={send} disabled={sending || !!previewError}>
          {sending && <CircularProgress size={16} sx={{ mr: 1, color: '#fff' }} />}
          {t('api.msg.send')}
        </Button>
        {onSave
          ? <Button variant="outlined" onClick={() => onSave(payload())}>{t('api.msg.save')}</Button>
          : <Button variant="outlined" onClick={() => setSaveOpen(true)}>{t('api.msg.saveAsCase')}</Button>}
        {result && (
          <Stack direction="row" spacing={1} alignItems="center">
            <Chip size="small" color={result.success ? 'success' : 'error'} label={result.success ? (result.summary || 'OK') : t('api.msg.failed')} />
            <Typography variant="body2" color="text.secondary">{result.durationMs} ms{reply ? ` · ${reply.size} B` : ''}{result.transport ? ` · ${result.transport}` : ''}</Typography>
          </Stack>
        )}
      </Stack>

      <Box display="flex" gap={2} alignItems="flex-start" sx={{ flexDirection: { xs: 'column', lg: 'row' } }}>
        {/* 左栏：发送的请求报文 */}
        <Paper variant="outlined" sx={{ flex: 1, minWidth: 0, width: '100%', borderRadius: '12px', overflow: 'hidden' }}>
          <Box sx={{ px: 2, py: 1, bgcolor: '#f8fafc' }}><Typography variant="subtitle2" fontWeight={700}>{t('api.msg.requestPane')}</Typography></Box>
          <Tabs value={leftTab} onChange={(_, v) => setLeftTab(v)} sx={{ px: 1, minHeight: 40 }}>
            <Tab sx={{ minHeight: 40 }} label={t('api.msg.edit')} />
            <Tab sx={{ minHeight: 40 }} label={`${t('api.msg.assertionsTab')}${assertions.length + extracts.length ? ` (${assertions.length + extracts.length})` : ''}`} />
            <Tab sx={{ minHeight: 40 }} label={t('api.msg.preview')} />
          </Tabs>
          <Box sx={{ p: 2.5 }}>
            {leftTab === 0 && (protocol === 'Dns' ? <DnsForm v={dns} set={setDns} /> : <DhcpForm v={dhcp} set={setDhcp} />)}
            {leftTab === 1 && <AssertionsEditor protocol={protocol} rows={assertions} setRows={setAssertions} extracts={extracts} setExtracts={setExtracts} />}
            {leftTab === 2 && (
              previewError ? <Alert severity="error">{previewError}</Alert> :
              preview ? (<><Decoded protocol={protocol} m={preview.requestDecoded} /><Typography variant="subtitle2" fontWeight={700} mt={2} mb={1}>{t('api.msg.rawBytes')}</Typography><HexBlock hex={preview.requestHex} /></>) : null
            )}
            {leftTab === 0 && previewError && <Alert severity="error" sx={{ mt: 2 }}>{previewError}</Alert>}
          </Box>
        </Paper>

        {/* 右栏：收到的响应报文 */}
        <Paper variant="outlined" sx={{ flex: 1, minWidth: 0, width: '100%', borderRadius: '12px', overflow: 'hidden' }}>
          <Box sx={{ px: 2, py: 1, bgcolor: '#f8fafc' }}><Typography variant="subtitle2" fontWeight={700}>{t('api.msg.responsePane')}</Typography></Box>
          <Tabs value={rightTab} onChange={(_, v) => setRightTab(v)} sx={{ px: 1, minHeight: 40 }}>
            <Tab sx={{ minHeight: 40 }} label={t('api.msg.parsed')} />
            <Tab sx={{ minHeight: 40 }} label={t('api.msg.raw')} />
          </Tabs>
          <Box sx={{ p: 2.5, minHeight: 200 }}>
            {sending && <Typography color="text.secondary">{t('api.msg.waiting')}</Typography>}
            {!sending && sendError && <Alert severity="error">{sendError}</Alert>}
            {!sending && !sendError && !result && <Typography color="text.secondary">{t('api.msg.empty')}</Typography>}
            {!sending && result && (
              <>
                {result.error && <Alert severity="error" sx={{ mb: 2 }}>{result.error}</Alert>}
                {result.replies.length > 1 && (
                  <Stack direction="row" spacing={1} mb={2} flexWrap="wrap">
                    {result.replies.map((r, i) => (
                      <Chip key={i} clickable color={i === replyIndex ? 'primary' : 'default'} onClick={() => setReplyIndex(i)}
                        label={`#${i + 1} ${r.decoded?.messageType || ''} ← ${r.from}`} />
                    ))}
                  </Stack>
                )}
                {outcomes.length > 0 && (
                  <Box mb={2}>
                    <Typography variant="subtitle2" fontWeight={700} mb={0.5}>{t('api.msg.assertionResults')}</Typography>
                    {outcomes.map((o, i) => (
                      <Stack key={i} direction="row" spacing={1} alignItems="center" mb={0.5}>
                        <Chip size="small" color={o.passed ? 'success' : 'error'} label={o.passed ? 'PASS' : 'FAIL'} sx={{ width: 56 }} />
                        <Typography variant="body2" sx={mono}>{o.type}{o.path ? `[${o.path}]` : ''} - {o.passed ? (o.actualValue ?? '') : o.message}</Typography>
                      </Stack>
                    ))}
                  </Box>
                )}
                {Object.keys(extracted).length > 0 && (
                  <Box mb={2}>
                    <Typography variant="subtitle2" fontWeight={700} mb={0.5}>{t('api.msg.extractedVars')}</Typography>
                    {Object.entries(extracted).map(([k, v]) => <Typography key={k} variant="body2" sx={mono}>{k} = {v}</Typography>)}
                  </Box>
                )}
                {reply && (rightTab === 0 ? <Decoded protocol={protocol} m={reply.decoded} /> : <HexBlock hex={reply.hex} />)}
              </>
            )}
          </Box>
        </Paper>
      </Box>
      <Dialog open={saveOpen} onClose={() => setSaveOpen(false)}>
        <DialogTitle>{t('api.msg.saveAsCase')}</DialogTitle>
        <DialogContent>
          <TextField autoFocus fullWidth label={t('api.msg.caseName')} value={caseName} onChange={(e) => setCaseName(e.target.value)} sx={{ mt: 1, minWidth: 320 }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSaveOpen(false)}>{t('api.msg.cancel')}</Button>
          <Button variant="contained" disabled={!caseName.trim()} onClick={saveAsCase}>{t('api.msg.save')}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default MessageExchangePanel;
