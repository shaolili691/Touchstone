import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslate } from 'react-admin';
import {
  Alert, Button, Checkbox, Dropdown, Empty, Input, InputNumber, Menu, Radio, Select, Space, Spin, Switch, Table, Tabs, Tag, Tooltip,
} from '@arco-design/web-react';
import { IconDelete, IconDown, IconPlus } from '@arco-design/web-react/icon';
import { post } from '../qa/qaCommon.tsx';
import { ProcessorList, ScriptLogs } from '../project/pmCommon.tsx';
import { getApiEnvironment } from './apiEnv.tsx';
import { projectFetch, tenant } from '../../../services/api.ts';

/*
 * Shared pieces of API testing (design.md §7): HTTP, DNS and DHCP are siblings everywhere a request is created.
 * The request object is stored as JSON by the backend (ApiRequestRunner):
 *   HTTP     { method, url, headers, query, bodyType, body, form, auth, timeoutMs, skipTlsVerify, assertions, extracts }
 *   DNS/DHCP { spec, assertions, extracts }
 */

/** HTTP / DNS / DHCP are built in; protocol plugins (System › Plugin) add more, e.g. "TCP". */
export type Protocol = string;
export const PROTOCOLS: Protocol[] = ['HTTP', 'DNS', 'DHCP'];
export const isBuiltin = (p?: string) => PROTOCOLS.includes(p || 'HTTP');

/* ================= protocol plugins ================= */

export type PluginField = { key: string; label: string; type: string; required: boolean; default?: string; options?: string[]; placeholder?: string };
export type ProtocolInfo = { protocol: string; name: string; builtin: boolean; version?: string; fields?: PluginField[] };

/** Protocols of the current project (built-ins + enabled plugins), cached per project; plugin fields are kept for emptyRequest. */
const pluginFields: Record<string, PluginField[]> = {};
let protocolCache: { key: string; promise: Promise<ProtocolInfo[]> } | null = null;
const BUILTIN_INFO: ProtocolInfo[] = PROTOCOLS.map((p) => ({ protocol: p, name: p, builtin: true }));
export const loadProtocols = (force = false): Promise<ProtocolInfo[]> => {
  const key = String(tenant.projectId ?? '');
  if (!force && protocolCache?.key === key) return protocolCache.promise;
  const promise = projectFetch<ProtocolInfo[]>('/protocols').then((list) => {
    list.forEach((p) => { if (!p.builtin && p.fields) pluginFields[p.protocol] = p.fields; });
    return list;
  }).catch(() => BUILTIN_INFO);
  protocolCache = { key, promise };
  return promise;
};
export const useProtocols = (): ProtocolInfo[] => {
  const [list, setList] = useState<ProtocolInfo[]>(BUILTIN_INFO);
  useEffect(() => { let alive = true; loadProtocols().then((l) => { if (alive) setList(l); }); return () => { alive = false; }; }, []);
  return list;
};
/** Form fields of a plugin protocol (empty until the protocol list has loaded). */
export const fieldsOf = (protocol: string) => pluginFields[protocol] || [];
const pluginDefaults = (protocol: string) => Object.fromEntries(fieldsOf(protocol).map((f) => [f.key, f.type === 'switch' ? f.default === 'true' : (f.default ?? '')]));
export type KV = { key: string; value: string; enabled?: boolean };
export type Assertion = { type: string; path?: string; operator: string; expectedValue: string };
export type Extract = { variableName: string; source: string; path: string };
export type ApiRequest = Record<string, any> & { assertions?: Assertion[]; extracts?: Extract[] };
export type RunResult = {
  protocol: Protocol; status: 'SUCCESS' | 'ERROR'; durationMs: number; request?: any; response?: any;
  assertions: { type: string; path?: string; passed: boolean; actualValue?: string; expectedValue: string; message?: string }[];
  extracted: Record<string, string>; error?: string; logs?: { level: string; message: string }[]; stopped?: boolean;
};

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const METHOD_COLORS: Record<string, string> = { GET: 'green', POST: 'orangered', PUT: 'arcoblue', PATCH: 'purple', DELETE: 'red', HEAD: 'cyan', OPTIONS: 'gray' };
export const PROTOCOL_COLORS: Record<string, string> = { HTTP: 'arcoblue', DNS: 'cyan', DHCP: 'purple' };

export const emptyHttp = (): ApiRequest => ({
  method: 'GET', url: '', headers: [], query: [], rest: [], bodyType: 'none', body: '', form: [], auth: { type: 'None', value: '', keyName: '' },
  timeoutMs: 10000, skipTlsVerify: false, assertions: [], extracts: [],
});
export const emptyDnsSpec = () => ({
  server: '8.8.8.8', port: 53, transport: 'udp', name: 'example.com', type: 'A', class: 'IN', rd: true, edns: false, dnssec: false, id: null, timeoutMs: 5000, fallbackToTcp: true,
});
export const emptyDhcpSpec = () => ({
  messageType: 'Discover', target: '', serverPort: 67, localAddress: '', clientPort: 68, clientMac: '02:00:00:00:00:01', xid: null, broadcastFlag: true,
  ciaddr: '0.0.0.0', giaddr: '0.0.0.0', options: [{ code: 55, format: 'u8list', value: '1,3,6,15,28,51' }], timeoutMs: 5000, collectMs: 500, allowLeaseChange: false,
});
export const emptyRequest = (p: Protocol): ApiRequest => {
  if (p === 'HTTP') return emptyHttp();
  if (!isBuiltin(p)) return { spec: pluginDefaults(p), timeoutMs: 10000, assertions: [], extracts: [] };
  return { spec: p === 'DNS' ? emptyDnsSpec() : emptyDhcpSpec(), assertions: [], extracts: [] };
};

/** Fill missing keys so editors never see undefined. */
export const normalizeRequest = (p: Protocol, r: any): ApiRequest => {
  const base = emptyRequest(p);
  if (!r || typeof r !== 'object') return base;
  if (p === 'HTTP') return { ...base, ...r, auth: { ...base.auth, ...(r.auth || {}) } };
  return { ...base, ...r, spec: { ...base.spec, ...(r.spec || {}) } };
};

/** Method / summary text for lists. */
export const requestSummary = (p: Protocol, r: ApiRequest) => {
  if (p === 'DNS') return { method: r.spec?.type || 'A', path: `${r.spec?.server || ''} ${r.spec?.name || ''}`.trim() };
  if (p === 'DHCP') return { method: r.spec?.messageType || 'Discover', path: r.spec?.target || 'broadcast' };
  if (!isBuiltin(p)) return { method: p, path: String(Object.values(r.spec || {}).find((v) => v !== '' && v != null && typeof v !== 'boolean') ?? '') };
  return { method: (r.method || 'GET').toUpperCase(), path: r.url || '' };
};

/** Method / protocol as coloured text (baseline: tree leaves, request tabs, method select). */
const METHOD_TEXT_COLORS: Record<string, string> = {
  GET: 'rgb(var(--success-7))', HEAD: 'rgb(var(--success-7))', POST: 'rgb(var(--warning-7))', PUT: 'rgb(var(--link-7))', OPTIONS: 'rgb(var(--link-7))',
  DELETE: 'rgb(var(--danger-6))', PATCH: 'rgb(var(--primary-7))',
};
export const methodColor = (method?: string | null) => METHOD_TEXT_COLORS[(method || 'GET').toUpperCase()] || 'rgb(var(--link-7))';
export const MethodName = ({ protocol, method, style }: { protocol?: string; method?: string | null; style?: React.CSSProperties }) => {
  const text = protocol && protocol !== 'HTTP' ? protocol : (method || 'GET').toUpperCase();
  return <span className="ms-method-name" style={{ color: methodColor(protocol && protocol !== 'HTTP' ? protocol : method), ...style }}>{text}</span>;
};

export const ProtocolTag = ({ protocol }: { protocol?: string }) => <Tag size="small" color={PROTOCOL_COLORS[protocol || 'HTTP'] || 'magenta'}>{protocol || 'HTTP'}</Tag>;

export const MethodTag = ({ protocol, method }: { protocol?: string; method?: string | null }) => (
  protocol && protocol !== 'HTTP'
    ? <Tag size="small" color={PROTOCOL_COLORS[protocol] || 'magenta'}>{isBuiltin(protocol) ? `${protocol} ${method}` : protocol}</Tag>
    : <Tag size="small" color={METHOD_COLORS[(method || 'GET').toUpperCase()] || 'gray'}>{(method || 'GET').toUpperCase()}</Tag>
);

const API_STATUS_COLORS: Record<string, string> = { PROCESSING: 'arcoblue', DEBUGGING: 'orange', DONE: 'green', DEPRECATED: 'gray' };
export const API_STATUSES = ['PROCESSING', 'DEBUGGING', 'DONE', 'DEPRECATED'];

export const ApiStatusTag = ({ code }: { code?: string }) => {
  const translate = useTranslate();
  return code ? <Tag size="small" color={API_STATUS_COLORS[code] || 'gray'}>{translate(`apiTest.status.${code}`, { _: code })}</Tag> : <span>-</span>;
};

export const ApiStatusSelect = ({ value, onChange, allowClear, style, placeholder }: { value?: string; onChange: (v: string) => void; allowClear?: boolean; style?: React.CSSProperties; placeholder?: string }) => {
  const translate = useTranslate();
  return (
    <Select value={value} onChange={onChange} allowClear={allowClear} style={style} placeholder={placeholder}>
      {API_STATUSES.map((s) => <Select.Option key={s} value={s}>{translate(`apiTest.status.${s}`)}</Select.Option>)}
    </Select>
  );
};

const RESULT_COLORS: Record<string, string> = { SUCCESS: 'green', ERROR: 'red', PENDING: 'gray', SKIPPED: 'gray' };
export const ResultTag = ({ code }: { code?: string }) => {
  const translate = useTranslate();
  return <Tag size="small" color={RESULT_COLORS[code || 'PENDING'] || 'gray'}>{translate(`apiTest.result.${code || 'PENDING'}`, { _: code })}</Tag>;
};

/** "New request" with HTTP / DNS / DHCP at the same level (user request 2026-11-22). */
export const NewRequestButton = ({ onCreate, label, type = 'primary', disabled }: { onCreate: (p: Protocol) => void; label?: string; type?: 'primary' | 'outline' | 'secondary'; disabled?: boolean }) => {
  const translate = useTranslate();
  const protocols = useProtocols();
  return (
    <Dropdown disabled={disabled} trigger="click" position="bl" droplist={(
      <Menu onClickMenuItem={(k) => onCreate(k as Protocol)}>
        {protocols.map((p) => (
          <Menu.Item key={p.protocol}>
            <Space><ProtocolTag protocol={p.protocol} /><span>{p.builtin ? translate(`apiTest.protocolDesc.${p.protocol}`) : `${p.name}${p.version ? ` ${p.version}` : ''}`}</span></Space>
          </Menu.Item>
        ))}
      </Menu>
    )}>
      <Button type={type} icon={<IconPlus />} disabled={disabled}>{label || translate('apiTest.newRequest')} <IconDown style={{ marginLeft: 4 }} /></Button>
    </Dropdown>
  );
};

/* ================= small editors ================= */

/** Key / value table; an empty last row is kept so typing adds a row. */
export const KeyValueTable = ({ value, onChange, keyPlaceholder, valuePlaceholder }: { value: KV[]; onChange: (v: KV[]) => void; keyPlaceholder?: string; valuePlaceholder?: string }) => {
  const translate = useTranslate();
  const rows = [...(value || []), { key: '', value: '', enabled: true, __new: true } as any];
  const set = (i: number, patch: Partial<KV>) => {
    const next = [...(value || [])];
    if (i >= next.length) next.push({ key: '', value: '', enabled: true, ...patch });
    else next[i] = { ...next[i], ...patch };
    onChange(next);
  };
  return (
    <Table size="small" border={{ wrapper: true, cell: true }} pagination={false} rowKey={(r: any) => String(rows.indexOf(r))} data={rows}
      columns={[
        { title: '', width: 40, render: (_: any, r: any, i) => (r.__new ? null : <Checkbox checked={r.enabled !== false} onChange={(v) => set(i, { enabled: v })} />) },
        { title: translate('apiTest.key'), render: (_: any, r: any, i) => <Input size="small" value={r.key} placeholder={keyPlaceholder || translate('apiTest.key')} onChange={(v) => set(i, { key: v })} /> },
        { title: translate('apiTest.value'), render: (_: any, r: any, i) => <Input size="small" value={r.value} placeholder={valuePlaceholder || translate('apiTest.value')} onChange={(v) => set(i, { value: v })} /> },
        { title: '', width: 44, render: (_: any, r: any, i) => (r.__new ? null : <Button size="mini" type="text" icon={<IconDelete />} onClick={() => onChange(value.filter((_x, k) => k !== i))} />) },
      ]} />
  );
};

const OPERATORS = ['Equals', 'NotEquals', 'Contains', 'NotContains', 'Regex', 'LessThanOrEqual', 'GreaterThanOrEqual'];
const ASSERT_TYPES_BY: Record<string, string[]> = {
  HTTP: ['StatusCode', 'Duration', 'BodyContains', 'BodyNotContains', 'Header', 'JsonPath'],
  DNS: ['Rcode', 'AnswerCount', 'AnswerValue', 'Flag', 'Duration'],
  DHCP: ['ReplyType', 'ReplyCount', 'Yiaddr', 'OptionValue', 'Duration'],
};
/** Plugin responses are checked like HTTP responses. */
const ASSERT_TYPES = new Proxy(ASSERT_TYPES_BY, { get: (t, k: string) => t[k] || t.HTTP });
/** Protocols whose response has the HTTP shape (status / headers / body). */
const httpLike = (p: string) => p === 'HTTP' || !isBuiltin(p);
const PATH_HINT: Record<string, string> = {
  Header: 'Content-Type', JsonPath: 'data.items[0].id', AnswerValue: 'A / AAAA / MX', Flag: 'AA / TC / RD / RA / AD / CD', OptionValue: '3 / 6 / 54',
};
const NO_OPERATOR = ['BodyContains', 'BodyNotContains'];

export const AssertionsEditor = ({ protocol, value, onChange }: { protocol: Protocol; value: Assertion[]; onChange: (v: Assertion[]) => void }) => {
  const translate = useTranslate();
  const set = (i: number, patch: Partial<Assertion>) => onChange(value.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  return (
    <div>
      {value.length === 0 && <div style={{ color: 'var(--color-text-4)', marginBottom: 8 }}>{translate('apiTest.noAssertions')}</div>}
      {value.map((r, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          <Select size="small" style={{ width: 160 }} value={r.type} onChange={(v) => set(i, { type: v })}>
            {ASSERT_TYPES[protocol].map((t) => <Select.Option key={t} value={t}>{translate(`apiTest.assert.${t}`, { _: t })}</Select.Option>)}
          </Select>
          <Input size="small" style={{ width: 180 }} disabled={!PATH_HINT[r.type]} placeholder={PATH_HINT[r.type] || ''} value={r.path || ''} onChange={(v) => set(i, { path: v })} />
          <Select size="small" style={{ width: 150 }} disabled={NO_OPERATOR.includes(r.type)} value={r.operator} onChange={(v) => set(i, { operator: v })}>
            {OPERATORS.map((o) => <Select.Option key={o} value={o}>{translate(`apiTest.op.${o}`, { _: o })}</Select.Option>)}
          </Select>
          <Input size="small" style={{ flex: 1 }} placeholder={translate('apiTest.expected')} value={r.expectedValue} onChange={(v) => set(i, { expectedValue: v })} />
          <Button size="small" type="text" icon={<IconDelete />} onClick={() => onChange(value.filter((_x, k) => k !== i))} />
        </div>
      ))}
      <Button size="small" type="outline" icon={<IconPlus />}
        onClick={() => onChange([...value, { type: ASSERT_TYPES[protocol][0], path: '', operator: 'Equals', expectedValue: protocol === 'HTTP' ? '200' : '' }])}>
        {translate('apiTest.addAssertion')}
      </Button>
    </div>
  );
};

export const ExtractsEditor = ({ protocol, value, onChange }: { protocol: Protocol; value: Extract[]; onChange: (v: Extract[]) => void }) => {
  const translate = useTranslate();
  const set = (i: number, patch: Partial<Extract>) => onChange(value.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const hint = httpLike(protocol) ? 'data.token' : protocol === 'DNS' ? 'answer[0] | answer:A | rcode' : 'yiaddr | type | option:54';
  return (
    <div>
      <div style={{ color: 'var(--color-text-4)', marginBottom: 8 }}>{translate('apiTest.extractHint')}</div>
      {value.map((r, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          <Input size="small" style={{ width: 180 }} placeholder={translate('apiTest.variableName')} value={r.variableName} onChange={(v) => set(i, { variableName: v })} />
          {httpLike(protocol) && (
            <Select size="small" style={{ width: 150 }} value={r.source} onChange={(v) => set(i, { source: v })}>
              {['Body', 'Header', 'StatusCode'].map((s) => <Select.Option key={s} value={s}>{translate(`apiTest.source.${s}`)}</Select.Option>)}
            </Select>
          )}
          <Input size="small" style={{ flex: 1 }} disabled={r.source === 'StatusCode'} placeholder={r.source === 'Header' ? 'Content-Type' : hint} value={r.path} onChange={(v) => set(i, { path: v })} />
          <Button size="small" type="text" icon={<IconDelete />} onClick={() => onChange(value.filter((_x, k) => k !== i))} />
        </div>
      ))}
      <Button size="small" type="outline" icon={<IconPlus />} onClick={() => onChange([...value, { variableName: '', source: httpLike(protocol) ? 'Body' : protocol === 'DNS' ? 'Dns' : 'Dhcp', path: '' }])}>
        {translate('apiTest.addExtract')}
      </Button>
    </div>
  );
};

/* ================= DNS / DHCP forms ================= */

const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'SOA', 'PTR', 'SRV', 'CAA', 'DS', 'DNSKEY', 'ANY'];
const DHCP_TYPES = ['Discover', 'Request', 'Inform', 'Release', 'Decline'];
const OPTION_FORMATS = ['ip', 'ips', 'string', 'u8', 'u16', 'u32', 'u8list', 'hex'];

const Field = ({ label, children, width }: { label: string; children: React.ReactNode; width?: number | string }) => (
  <div style={{ width: width || '100%', minWidth: 0 }}>
    <div style={{ color: 'var(--color-text-3)', fontSize: 12, marginBottom: 4 }}>{label}</div>
    {children}
  </div>
);
const Row = ({ children }: { children: React.ReactNode }) => <div style={{ display: 'flex', gap: 12, marginBottom: 12 }}>{children}</div>;

const DnsForm = ({ v, set }: { v: any; set: (v: any) => void }) => {
  const translate = useTranslate();
  const up = (p: any) => set({ ...v, ...p });
  return (
    <div>
      <Row>
        <Field label={translate('api.msg.dns.server')}><Input value={v.server} onChange={(x) => up({ server: x })} /></Field>
        <Field label={translate('api.msg.port')} width={100}><InputNumber min={1} max={65535} value={v.port} onChange={(x) => up({ port: x })} /></Field>
        <Field label={translate('api.msg.dns.transport')} width={110}>
          <Select value={v.transport} onChange={(x) => up({ transport: x })}><Select.Option value="udp">UDP</Select.Option><Select.Option value="tcp">TCP</Select.Option></Select>
        </Field>
      </Row>
      <Row><Field label={translate('api.msg.dns.name')}><Input value={v.name} onChange={(x) => up({ name: x })} /></Field></Row>
      <Row>
        <Field label={translate('api.msg.dns.type')}><Select value={v.type} onChange={(x) => up({ type: x })} showSearch>{DNS_TYPES.map((t) => <Select.Option key={t} value={t}>{t}</Select.Option>)}</Select></Field>
        <Field label={translate('api.msg.dns.class')} width={100}><Select value={v.class} onChange={(x) => up({ class: x })}>{['IN', 'CH', 'HS'].map((t) => <Select.Option key={t} value={t}>{t}</Select.Option>)}</Select></Field>
        <Field label={translate('api.msg.dns.id')} width={150}><InputNumber min={0} max={65535} placeholder={translate('api.msg.random')} value={v.id ?? undefined} onChange={(x) => up({ id: x ?? null })} /></Field>
      </Row>
      <Space wrap style={{ marginBottom: 12 }}>
        <Checkbox checked={v.rd} onChange={(x) => up({ rd: x })}>{translate('api.msg.dns.rd')}</Checkbox>
        <Checkbox checked={v.edns} onChange={(x) => up({ edns: x, dnssec: x ? v.dnssec : false })}>EDNS</Checkbox>
        <Checkbox checked={v.dnssec} disabled={!v.edns} onChange={(x) => up({ dnssec: x })}>DO (DNSSEC)</Checkbox>
        <Checkbox checked={v.fallbackToTcp} onChange={(x) => up({ fallbackToTcp: x })}>{translate('api.msg.dns.fallbackTcp')}</Checkbox>
      </Space>
      <Field label={translate('api.msg.timeout')} width={160}><InputNumber min={100} max={60000} value={v.timeoutMs} onChange={(x) => up({ timeoutMs: x })} /></Field>
    </div>
  );
};

const DhcpForm = ({ v, set }: { v: any; set: (v: any) => void }) => {
  const translate = useTranslate();
  const up = (p: any) => set({ ...v, ...p });
  const setOpt = (i: number, p: any) => up({ options: v.options.map((o: any, k: number) => (k === i ? { ...o, ...p } : o)) });
  const leaseChanging = ['Request', 'Release', 'Decline'].includes(v.messageType);
  return (
    <div>
      <Row>
        <Field label={translate('api.msg.dhcp.messageType')} width={160}>
          <Select value={v.messageType} onChange={(x) => up({ messageType: x, allowLeaseChange: false })}>{DHCP_TYPES.map((t) => <Select.Option key={t} value={t}>{t}</Select.Option>)}</Select>
        </Field>
        <Field label={translate('api.msg.dhcp.target')}><Input value={v.target} placeholder={translate('api.msg.dhcp.broadcast')} onChange={(x) => up({ target: x })} /></Field>
        <Field label={translate('api.msg.port')} width={100}><InputNumber min={1} max={65535} value={v.serverPort} onChange={(x) => up({ serverPort: x })} /></Field>
      </Row>
      <Row>
        <Field label={translate('api.msg.dhcp.clientMac')}><Input value={v.clientMac} onChange={(x) => up({ clientMac: x })} /></Field>
        <Field label="xid" width={160}><InputNumber min={0} placeholder={translate('api.msg.random')} value={v.xid ?? undefined} onChange={(x) => up({ xid: x ?? null })} /></Field>
      </Row>
      <Row>
        <Field label="ciaddr"><Input value={v.ciaddr} onChange={(x) => up({ ciaddr: x })} /></Field>
        <Field label="giaddr"><Input value={v.giaddr} onChange={(x) => up({ giaddr: x })} /></Field>
        <Field label={translate('api.msg.dhcp.localAddress')}><Input value={v.localAddress} onChange={(x) => up({ localAddress: x })} /></Field>
      </Row>
      <Checkbox checked={v.broadcastFlag} onChange={(x) => up({ broadcastFlag: x })} style={{ marginBottom: 12 }}>{translate('api.msg.dhcp.broadcastFlag')}</Checkbox>
      <div style={{ fontWeight: 500, margin: '8px 0' }}>{translate('api.msg.dhcp.options')}</div>
      {v.options.map((o: any, i: number) => (
        <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          <InputNumber size="small" style={{ width: 90 }} min={1} max={254} value={o.code} onChange={(x) => setOpt(i, { code: x })} />
          <Select size="small" style={{ width: 110 }} value={o.format} onChange={(x) => setOpt(i, { format: x })}>{OPTION_FORMATS.map((f) => <Select.Option key={f} value={f}>{f}</Select.Option>)}</Select>
          <Input size="small" style={{ flex: 1 }} value={o.value} onChange={(x) => setOpt(i, { value: x })} />
          <Button size="small" type="text" icon={<IconDelete />} onClick={() => up({ options: v.options.filter((_x: any, k: number) => k !== i) })} />
        </div>
      ))}
      <Button size="small" type="outline" icon={<IconPlus />} onClick={() => up({ options: [...v.options, { code: 12, format: 'string', value: '' }] })}>{translate('api.msg.dhcp.addOption')}</Button>
      <div style={{ color: 'var(--color-text-4)', fontSize: 12, margin: '4px 0 12px' }}>{translate('api.msg.dhcp.option53Hint')}</div>
      <Row>
        <Field label={translate('api.msg.timeout')} width={160}><InputNumber min={100} max={60000} value={v.timeoutMs} onChange={(x) => up({ timeoutMs: x })} /></Field>
        <Field label={translate('api.msg.dhcp.collectMs')} width={200}><InputNumber min={0} max={30000} value={v.collectMs} onChange={(x) => up({ collectMs: x })} /></Field>
      </Row>
      {leaseChanging && (
        <Alert type="warning" content={(
          <Space>{translate('api.msg.dhcp.leaseWarning', { type: v.messageType })}
            <Checkbox checked={v.allowLeaseChange} onChange={(x) => up({ allowLeaseChange: x })}>{translate('api.msg.dhcp.allowLeaseChange')}</Checkbox>
          </Space>
        )} />
      )}
    </div>
  );
};

/* ================= message decoding views ================= */

const mono: React.CSSProperties = { fontFamily: 'Consolas, "Courier New", monospace', fontSize: 12.5 };

export const hexDump = (hex: string): string => {
  const bytes = (hex || '').match(/.{1,2}/g) || [];
  const rows: string[] = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const chunk = bytes.slice(i, i + 16);
    const left = chunk.map((b) => b.toLowerCase()).join(' ').padEnd(47, ' ');
    const ascii = chunk.map((b) => { const c = parseInt(b, 16); return c >= 32 && c < 127 ? String.fromCharCode(c) : '.'; }).join('');
    rows.push(`${i.toString(16).padStart(4, '0')}  ${left}  ${ascii}`);
  }
  return rows.join('\n');
};

const HexBlock = ({ hex }: { hex: string }) => <pre className="ms-code-block" style={{ ...mono, margin: 0 }}>{hexDump(hex)}</pre>;

const KvTable = ({ rows }: { rows: [string, React.ReactNode][] }) => (
  <table className="ms-kv-table"><tbody>{rows.map(([k, v]) => <tr key={k}><td>{k}</td><td style={mono}>{v}</td></tr>)}</tbody></table>
);

const DnsRecords = ({ title, rows }: { title: string; rows: any[] }) => (rows?.length ? (
  <div style={{ marginBottom: 12 }}>
    <div style={{ fontWeight: 500, margin: '8px 0 4px' }}>{title} ({rows.length})</div>
    <Table size="small" pagination={false} border={false} rowKey={(r: any) => `${r.name}-${r.type}-${r.data}`} data={rows}
      columns={['name', 'type', 'class', 'ttl', 'data'].map((k) => ({ title: k.toUpperCase(), dataIndex: k, render: (v: any) => <span style={mono}>{String(v ?? '')}</span> }))} />
  </div>
) : null);

export const DnsDecoded = ({ m }: { m: any }) => {
  const translate = useTranslate();
  if (!m) return null;
  const flag = (on: boolean, name: string) => <Tag key={name} size="small" color={on ? 'arcoblue' : undefined} style={{ marginRight: 4 }}>{name}</Tag>;
  return (
    <div>
      {m.error && <Alert type="warning" content={translate('api.msg.partialDecode', { error: m.error })} style={{ marginBottom: 8 }} />}
      <KvTable rows={[
        ['ID', m.id], ['Flags', <>{flag(m.qr, 'QR')}{flag(m.aa, 'AA')}{flag(m.tc, 'TC')}{flag(m.rd, 'RD')}{flag(m.ra, 'RA')}{flag(m.ad, 'AD')}{flag(m.cd, 'CD')}</>],
        ['OPCODE', m.opcode], ['RCODE', `${m.rcodeName} (${m.rcode})`],
      ]} />
      {m.questions?.length > 0 && (
        <div style={{ margin: '8px 0' }}>
          <div style={{ fontWeight: 500 }}>Question ({m.questions.length})</div>
          {m.questions.map((q: any, i: number) => <div key={i} style={mono}>{q.name}  {q.class}  {q.type}</div>)}
        </div>
      )}
      <DnsRecords title="Answer" rows={m.answers} />
      <DnsRecords title="Authority" rows={m.authority} />
      <DnsRecords title="Additional" rows={m.additional} />
    </div>
  );
};

export const DhcpDecoded = ({ m }: { m: any }) => {
  const translate = useTranslate();
  if (!m) return null;
  return (
    <div>
      {m.error && <Alert type="warning" content={translate('api.msg.partialDecode', { error: m.error })} style={{ marginBottom: 8 }} />}
      <KvTable rows={[
        ['Message type', m.messageType || '-'], ['op / htype / hlen / hops', `${m.op} / ${m.htype} / ${m.hlen} / ${m.hops}`],
        ['xid', `0x${Number(m.xid).toString(16).toUpperCase()}`], ['flags', m.broadcastFlag ? 'BROADCAST' : 'unicast'],
        ['ciaddr', m.ciaddr], ['yiaddr', m.yiaddr], ['siaddr', m.siaddr], ['giaddr', m.giaddr], ['chaddr', m.chaddr],
      ]} />
      <div style={{ fontWeight: 500, margin: '8px 0 4px' }}>{translate('api.msg.dhcp.options')} ({m.options?.length || 0})</div>
      <Table size="small" pagination={false} border={false} rowKey={(r: any) => `${r.code}-${r.value}`} data={m.options || []}
        columns={[{ title: '#', dataIndex: 'code', width: 60 }, { title: 'Name', dataIndex: 'name', width: 200 }, { title: 'Value', dataIndex: 'value', render: (v: any) => <span style={mono}>{v}</span> }]} />
    </div>
  );
};

const Decoded = ({ protocol, m }: { protocol: Protocol; m: any }) => (protocol === 'DNS' ? <DnsDecoded m={m} /> : <DhcpDecoded m={m} />);

/** Live "message preview" of the DNS / DHCP request (encoded by the backend, nothing is sent). */
/** Request form generated from a plugin's field list. */
const PluginForm = ({ protocol, v, set }: { protocol: string; v: Record<string, any>; set: (v: any) => void }) => {
  const translate = useTranslate();
  const fields = fieldsOf(protocol);
  if (!fields.length) return <Alert type="warning" content={translate('apiTest.plugin.notAvailable', { protocol })} />;
  const up = (k: string, value: any) => set({ ...v, [k]: value });
  return (
    <div data-testid="plugin-form">
      {fields.map((f) => (
        <div key={f.key} style={{ marginBottom: 12 }}>
          <div style={{ color: 'var(--color-text-2)', marginBottom: 4 }}>{f.label}{f.required && <span style={{ color: 'rgb(var(--danger-6))', marginLeft: 2 }}>*</span>}</div>
          {f.type === 'switch' ? <Switch size="small" checked={v?.[f.key] === true || v?.[f.key] === 'true'} onChange={(x) => up(f.key, x)} />
            : f.type === 'select' ? (
              <Select value={v?.[f.key] ?? f.default} onChange={(x) => up(f.key, x)} style={{ maxWidth: 360 }}>
                {(f.options || []).map((o) => <Select.Option key={o} value={o}>{o}</Select.Option>)}
              </Select>
            ) : f.type === 'textarea' ? <Input.TextArea autoSize={{ minRows: 3, maxRows: 16 }} value={v?.[f.key] ?? ''} placeholder={f.placeholder} onChange={(x) => up(f.key, x)} style={mono} />
              : f.type === 'password' ? <Input.Password value={v?.[f.key] ?? ''} placeholder={f.placeholder} onChange={(x) => up(f.key, x)} autoComplete="new-password" />
                : <Input value={v?.[f.key] ?? ''} placeholder={f.placeholder} onChange={(x) => up(f.key, x)} style={f.type === 'number' ? { maxWidth: 200 } : undefined} />}
        </div>
      ))}
    </div>
  );
};

const MessagePreview = ({ protocol, spec }: { protocol: Protocol; spec: any }) => {
  const translate = useTranslate();
  const [preview, setPreview] = useState<any>(null);
  const [error, setError] = useState('');
  const seq = useRef(0);
  const key = JSON.stringify(spec);
  useEffect(() => {
    const mine = ++seq.current;
    const t = setTimeout(() => {
      post(`/protocols/${protocol.toLowerCase()}/preview`, spec)
        .then((r) => { if (mine === seq.current) { setPreview(r); setError(''); } })
        .catch((e) => { if (mine === seq.current) { setPreview(null); setError(e.message); } });
    }, 300);
    return () => clearTimeout(t);
  }, [protocol, key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <Alert type="error" content={error} />;
  if (!preview) return <Spin />;
  return (
    <div>
      <Decoded protocol={protocol} m={preview.requestDecoded} />
      <div style={{ fontWeight: 500, margin: '12px 0 4px' }}>{translate('api.msg.rawBytes')}</div>
      <HexBlock hex={preview.requestHex} />
    </div>
  );
};

/* ================= request editor ================= */

const count = (n: number) => (n ? ` (${n})` : '');
const BODY_TYPES = ['none', 'form-data', 'form', 'json', 'xml', 'raw'];

/** Tabs below the URL bar (HTTP) or the left pane (DNS / DHCP). */
export const RequestEditor = ({ protocol, value, onChange, readOnly }: { protocol: Protocol; value: ApiRequest; onChange: (v: ApiRequest) => void; readOnly?: boolean }) => {
  const translate = useTranslate();
  const up = (p: Partial<ApiRequest>) => onChange({ ...value, ...p });
  const assertions = value.assertions || [];
  const extracts = value.extracts || [];
  const body = (
    <div style={readOnly ? { pointerEvents: 'none', opacity: 0.85 } : undefined}>
      {protocol === 'HTTP' ? (
        <Tabs defaultActiveTab="headers" size="small" className="ms-request-editor-tabs">
          <Tabs.TabPane key="headers" title={`${translate('apiTest.headers')}${count((value.headers || []).filter((q: KV) => q.key).length)}`}>
            <KeyValueTable value={value.headers || []} onChange={(v) => up({ headers: v })} keyPlaceholder="Content-Type" />
          </Tabs.TabPane>
          <Tabs.TabPane key="body" title={translate('apiTest.body')}>
            <Radio.Group type="button" size="small" value={value.bodyType || 'none'} onChange={(v) => up({ bodyType: v })} style={{ marginBottom: 12 }} data-testid="body-type">
              {BODY_TYPES.map((b) => <Radio key={b} value={b}>{translate(`apiTest.bodyType.${b}`)}</Radio>)}
            </Radio.Group>
            {['form', 'form-data'].includes(value.bodyType) && <KeyValueTable value={value.form || []} onChange={(v) => up({ form: v })} />}
            {['json', 'xml', 'raw'].includes(value.bodyType) && (
              <Input.TextArea value={value.body} onChange={(v) => up({ body: v })} autoSize={{ minRows: 8, maxRows: 24 }} style={mono}
                placeholder={value.bodyType === 'json' ? '{\n  "name": "{{userName}}"\n}' : ''} />
            )}
            {(!value.bodyType || value.bodyType === 'none') && <div className="ms-no-body">{translate('apiTest.noBody')}</div>}
          </Tabs.TabPane>
          <Tabs.TabPane key="params" title={`${translate('apiTest.params')}${count((value.query || []).filter((q: KV) => q.key).length)}`}>
            <KeyValueTable value={value.query || []} onChange={(v) => up({ query: v })} />
          </Tabs.TabPane>
          <Tabs.TabPane key="rest" title={`${translate('apiTest.rest')}${count((value.rest || []).filter((q: KV) => q.key).length)}`}>
            <div style={{ color: 'var(--color-text-4)', marginBottom: 8 }}>{translate('apiTest.restHint')}</div>
            <KeyValueTable value={value.rest || []} onChange={(v) => up({ rest: v })} keyPlaceholder="id" />
          </Tabs.TabPane>
          <Tabs.TabPane key="pre" title={`${translate('apiTest.pre')}${count((value.preProcessors || []).length)}`}>
            <ProcessorList value={value.preProcessors || []} onChange={(v) => up({ preProcessors: v })} readOnly={readOnly} />
          </Tabs.TabPane>
          <Tabs.TabPane key="post" title={`${translate('apiTest.post')}${count((value.postProcessors || []).length + extracts.length)}`}>
            <ProcessorList value={value.postProcessors || []} onChange={(v) => up({ postProcessors: v })} readOnly={readOnly} />
            <div className="ms-section-title" style={{ marginTop: 16 }}>{translate('apiTest.extracts')}</div>
            <ExtractsEditor protocol={protocol} value={extracts} onChange={(v) => up({ extracts: v })} />
          </Tabs.TabPane>
          <Tabs.TabPane key="assertions" title={`${translate('apiTest.assertions')}${count(assertions.length)}`}>
            <AssertionsEditor protocol={protocol} value={assertions} onChange={(v) => up({ assertions: v })} />
          </Tabs.TabPane>
          <Tabs.TabPane key="auth" title={translate('apiTest.auth')}>
            <Space direction="vertical" style={{ width: 480 }}>
              <Select value={value.auth?.type || 'None'} onChange={(v) => up({ auth: { ...value.auth, type: v } })}>
                {['None', 'Bearer', 'Basic', 'ApiKey'].map((a) => <Select.Option key={a} value={a}>{translate(`apiTest.authType.${a}`)}</Select.Option>)}
              </Select>
              {value.auth?.type === 'ApiKey' && <Input addBefore={translate('apiTest.headerName')} placeholder="X-API-Key" value={value.auth?.keyName} onChange={(v) => up({ auth: { ...value.auth, keyName: v } })} />}
              {value.auth?.type && value.auth.type !== 'None' && (
                <Input addBefore={translate(value.auth.type === 'Basic' ? 'apiTest.userPass' : 'apiTest.token')} value={value.auth?.value} placeholder={value.auth.type === 'Basic' ? 'user:password' : ''}
                  onChange={(v) => up({ auth: { ...value.auth, value: v } })} />
              )}
            </Space>
          </Tabs.TabPane>
          <Tabs.TabPane key="settings" title={translate('apiTest.settings')}>
            <Space direction="vertical">
              <Space>{translate('api.msg.timeout')}<InputNumber min={100} max={600000} value={value.timeoutMs} onChange={(v) => up({ timeoutMs: v })} style={{ width: 160 }} /></Space>
              <Space><Switch size="small" checked={!!value.skipTlsVerify} onChange={(v) => up({ skipTlsVerify: v })} />{translate('apiTest.skipTls')}</Space>
            </Space>
          </Tabs.TabPane>
        </Tabs>
      ) : (
        <Tabs defaultActiveTab="edit" size="small">
          <Tabs.TabPane key="edit" title={translate('api.msg.edit')}>
            {protocol === 'DNS' ? <DnsForm v={value.spec} set={(s) => up({ spec: s })} />
              : protocol === 'DHCP' ? <DhcpForm v={value.spec} set={(s) => up({ spec: s })} />
                : <PluginForm protocol={protocol} v={value.spec || {}} set={(s) => up({ spec: s })} />}
          </Tabs.TabPane>
          <Tabs.TabPane key="assertions" title={`${translate('apiTest.assertions')}${count(assertions.length)}`}>
            <AssertionsEditor protocol={protocol} value={assertions} onChange={(v) => up({ assertions: v })} />
          </Tabs.TabPane>
          <Tabs.TabPane key="extracts" title={`${translate('apiTest.extracts')}${count(extracts.length)}`}>
            <ExtractsEditor protocol={protocol} value={extracts} onChange={(v) => up({ extracts: v })} />
          </Tabs.TabPane>
          <Tabs.TabPane key="pre" title={`${translate('pm.processor.pre')}${count((value.preProcessors || []).length)}`}>
            <ProcessorList value={value.preProcessors || []} onChange={(v) => up({ preProcessors: v })} readOnly={readOnly} />
          </Tabs.TabPane>
          <Tabs.TabPane key="post" title={`${translate('pm.processor.post')}${count((value.postProcessors || []).length)}`}>
            <ProcessorList value={value.postProcessors || []} onChange={(v) => up({ postProcessors: v })} readOnly={readOnly} />
          </Tabs.TabPane>
          {isBuiltin(protocol) ? (
            <Tabs.TabPane key="preview" title={translate('api.msg.preview')}>
              <MessagePreview protocol={protocol} spec={value.spec} />
            </Tabs.TabPane>
          ) : (
            <Tabs.TabPane key="settings" title={translate('apiTest.settings')}>
              <Space>{translate('api.msg.timeout')}<InputNumber min={100} max={600000} value={value.timeoutMs ?? 10000} onChange={(v) => up({ timeoutMs: v })} style={{ width: 160 }} /></Space>
            </Tabs.TabPane>
          )}
        </Tabs>
      )}
    </div>
  );
  return body;
};

/* ================= response ================= */

const prettyBody = (body?: string) => {
  if (!body) return '';
  try { return JSON.stringify(JSON.parse(body), null, 2); } catch { return body; }
};

export const AssertionResults = ({ items }: { items: RunResult['assertions'] }) => {
  const translate = useTranslate();
  if (!items?.length) return <Empty description={translate('apiTest.noAssertionResults')} />;
  return (
    <Table size="small" pagination={false} border={false} rowKey={(r: any) => `${items.indexOf(r)}`} data={items}
      columns={[
        { title: translate('apiTest.result.title'), width: 90, render: (_: any, r: any) => <ResultTag code={r.passed ? 'SUCCESS' : 'ERROR'} /> },
        { title: translate('apiTest.assertionType'), render: (_: any, r: any) => `${translate(`apiTest.assert.${r.type}`, { _: r.type })}${r.path ? ` [${r.path}]` : ''}` },
        { title: translate('apiTest.expected'), dataIndex: 'expectedValue' },
        { title: translate('apiTest.actual'), dataIndex: 'actualValue', ellipsis: true, render: (v: any, r: any) => (r.passed ? v : r.message || v) },
      ]} />
  );
};

export const ResponsePanel = ({ protocol, result, loading }: { protocol: Protocol; result: RunResult | null; loading?: boolean }) => {
  const translate = useTranslate();
  const [reply, setReply] = useState(0);
  useEffect(() => setReply(0), [result]);
  if (loading) return <div style={{ padding: 24, color: 'var(--color-text-3)' }}><Spin style={{ marginRight: 8 }} />{translate('api.msg.waiting')}</div>;
  if (!result) return <Empty description={translate('apiTest.responseEmpty')} style={{ padding: 24 }} />;
  const r = result.response || {};
  const passCount = (result.assertions || []).filter((a) => a.passed).length;
  const header = (
    <Space size={16} style={{ marginBottom: 8, flexWrap: 'wrap' }}>
      <ResultTag code={result.status} />
      {httpLike(protocol) && r.statusCode != null && <span>{translate('apiTest.statusCode')}: <b style={{ color: r.statusCode < 400 ? 'rgb(var(--success-6))' : 'rgb(var(--danger-6))' }}>{r.statusCode}</b></span>}
      {protocol !== 'HTTP' && r.summary && <span data-testid="response-summary">{r.summary}</span>}
      <span>{translate('apiTest.duration')}: <b>{result.durationMs} ms</b></span>
      {protocol !== 'HTTP' && r.transport && <span>{r.transport}</span>}
      {(result.assertions || []).length > 0 && <span>{translate('apiTest.assertions')}: <b>{passCount}/{result.assertions.length}</b></span>}
    </Space>
  );
  const extracted = Object.entries(result.extracted || {});
  const common = [
    <Tabs.TabPane key="assertions" title={`${translate('apiTest.assertions')}${count(result.assertions?.length || 0)}`}><AssertionResults items={result.assertions} /></Tabs.TabPane>,
    <Tabs.TabPane key="extracted" title={`${translate('apiTest.extracted')}${count(extracted.length)}`}>
      {extracted.length ? <KvTable rows={extracted.map(([k, v]) => [k, v])} /> : <Empty />}
    </Tabs.TabPane>,
    <Tabs.TabPane key="request" title={translate('apiTest.actualRequest')}><pre className="ms-code-block" style={mono}>{JSON.stringify(result.request ?? {}, null, 2)}</pre></Tabs.TabPane>,
    <Tabs.TabPane key="logs" title={`${translate('pm.processor.logs')}${count(result.logs?.length || 0)}`}><ScriptLogs logs={result.logs} /></Tabs.TabPane>,
  ];
  if (httpLike(protocol)) {
    return (
      <div>
        {header}
        {result.error && <Alert type="error" content={result.error} style={{ marginBottom: 8 }} />}
        <Tabs defaultActiveTab="body" size="small">
          <Tabs.TabPane key="body" title={translate('apiTest.responseBody')}><pre className="ms-code-block" style={{ ...mono, maxHeight: 480 }}>{prettyBody(r.body)}</pre></Tabs.TabPane>
          <Tabs.TabPane key="headers" title={`${translate('apiTest.responseHeaders')}${count(Object.keys(r.headers || {}).length)}`}>
            <KvTable rows={Object.entries(r.headers || {}).map(([k, v]) => [k, String(v)])} />
          </Tabs.TabPane>
          {common}
        </Tabs>
      </div>
    );
  }
  const replies: any[] = r.replies || [];
  const current = replies[reply];
  return (
    <div>
      {header}
      {(result.error || r.error) && <Alert type="error" content={result.error || r.error} style={{ marginBottom: 8 }} />}
      {replies.length > 1 && (
        <Space wrap style={{ marginBottom: 8 }}>
          {replies.map((x, i) => <Tag key={i} checkable checked={i === reply} onCheck={() => setReply(i)}>#{i + 1} {x.decoded?.messageType || ''} ← {x.from}</Tag>)}
        </Space>
      )}
      <Tabs defaultActiveTab="parsed" size="small">
        <Tabs.TabPane key="parsed" title={translate('api.msg.parsed')}>{current ? <Decoded protocol={protocol} m={current.decoded} /> : <Empty description={translate('apiTest.noReply')} />}</Tabs.TabPane>
        <Tabs.TabPane key="raw" title={translate('api.msg.raw')}>{current ? <HexBlock hex={current.hex} /> : <Empty />}</Tabs.TabPane>
        {common}
      </Tabs>
    </div>
  );
};

/**
 * A complete request workbench: HTTP has the URL bar on top with the editor above the response (like the baseline);
 * DNS / DHCP use two panes — left the request message, right the response message (design requirement §5.4.4).
 */
export const RequestWorkbench = ({ protocol, value, onChange, onSend, sending, result, actions, readOnly, sendLabel, protocolSelect }: {
  protocol: Protocol; value: ApiRequest; onChange: (v: ApiRequest) => void; onSend?: () => void; sending?: boolean; result: RunResult | null;
  actions?: React.ReactNode; readOnly?: boolean; sendLabel?: string;
  /** Shown first in the request line (the debug page's protocol select, baseline layout). */
  protocolSelect?: React.ReactNode;
}) => {
  const translate = useTranslate();
  const sendButton = onSend && (
    <Button type="primary" loading={sending} onClick={onSend} data-testid="request-send">{sendLabel || translate('apiTest.serverExecute')}</Button>
  );
  if (protocol === 'HTTP') {
    return (
      <div>
        <div className="ms-request-line">
          {protocolSelect}
          <Input.Group compact className="ms-request-url">
            <Select disabled={readOnly} value={(value.method || 'GET').toUpperCase()} onChange={(v) => onChange({ ...value, method: v })} style={{ width: 110 }}
              renderFormat={(_o, v) => <MethodName method={v as string} />} data-testid="request-method">
              {METHODS.map((m) => <Select.Option key={m} value={m}><MethodName method={m} /></Select.Option>)}
            </Select>
            <Input disabled={readOnly} value={value.url} onChange={(v) => onChange({ ...value, url: v })} placeholder={translate('apiTest.urlPlaceholder')}
              onPressEnter={onSend} style={{ width: 'calc(100% - 110px)' }} />
          </Input.Group>
          {sendButton}
          {actions}
        </div>
        <RequestEditor protocol={protocol} value={value} onChange={onChange} readOnly={readOnly} />
        <div className="ms-section-title" style={{ marginTop: 16 }}>{translate('apiTest.response')}</div>
        <div className="ms-response-box"><ResponsePanel protocol={protocol} result={result} loading={sending} /></div>
      </div>
    );
  }
  return (
    <div>
      <div className="ms-request-line">
        {protocolSelect || <ProtocolTag protocol={protocol} />}
        <span style={{ color: 'var(--color-text-3)', flex: 1 }}>{isBuiltin(protocol) ? translate(`apiTest.protocolDesc.${protocol}`) : protocol}</span>
        {sendButton}
        {actions}
      </div>
      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        <div className="ms-pane">
          <div className="ms-pane-title">{translate('api.msg.requestPane')}</div>
          <div style={{ padding: 12 }}><RequestEditor protocol={protocol} value={value} onChange={onChange} readOnly={readOnly} /></div>
        </div>
        <div className="ms-pane">
          <div className="ms-pane-title">{translate('api.msg.responsePane')}</div>
          <div style={{ padding: 12 }}><ResponsePanel protocol={protocol} result={result} loading={sending} /></div>
        </div>
      </div>
    </div>
  );
};

/** POST /api-debug/run with the request as it is in the editor. */
export const runRequest = (protocol: Protocol, request: ApiRequest, moduleId?: number | null): Promise<RunResult> =>
  post('/api-debug/run', { protocol, request, environmentId: getApiEnvironment(), moduleId: moduleId ?? undefined });

/** Tooltip wrapper used for long URLs in tables. */
export const PathText = ({ protocol, method, path }: { protocol?: string; method?: string | null; path?: string | null }) => (
  <Tooltip content={path || '-'}><span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', maxWidth: '100%' }}>
    <MethodTag protocol={protocol} method={method} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{path || '-'}</span>
  </span></Tooltip>
);

export const useStableRequest = (protocol: Protocol, raw: any) => useMemo(() => normalizeRequest(protocol, raw), [protocol, raw]);
