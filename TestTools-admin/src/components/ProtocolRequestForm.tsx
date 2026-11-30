// src/components/ProtocolRequestForm.tsx
// 请求构建区：字段跟随 Protocol 切换。HTTP/HTTPS 为真实可用字段，Dns/Dhcp 字段先展示但禁用，
// 与后端 DnsProtocolClient/DhcpProtocolClient 目前抛 NotSupportedException 的占位实现保持一致。
import React from 'react';
import {
  Box,
  MenuItem,
  Select,
  TextField,
  InputLabel,
  FormControl,
  Switch,
  FormControlLabel,
  Typography,
} from '@mui/material';
import KeyValueEditor, { KeyValuePair } from './KeyValueEditor.tsx';

export interface ProbeRequestValue {
  protocol: string; // Http | Https | Dns | Dhcp
  method: string;
  url: string;
  headers: Record<string, string>;
  queryParams: Record<string, string>;
  body?: string;
  bodyType?: string; // raw | json | form | xml
  authType: string; // None | Bearer | Basic | ApiKey
  authValue?: string;
  authKeyName?: string;
  timeoutMs: number;
  skipTlsVerify: boolean;
}

export const emptyProbeRequest = (): ProbeRequestValue => ({
  protocol: 'Http',
  method: 'GET',
  url: '',
  headers: {},
  queryParams: {},
  body: '',
  bodyType: 'json',
  authType: 'None',
  authValue: '',
  authKeyName: '',
  timeoutMs: 5000,
  skipTlsVerify: false,
});

export const recordToPairs = (record: Record<string, string> | undefined): KeyValuePair[] =>
  Object.entries(record || {}).map(([key, value]) => ({ key, value }));

export const pairsToRecord = (pairs: KeyValuePair[]): Record<string, string> =>
  pairs.reduce((acc, { key, value }) => {
    if (key) acc[key] = value;
    return acc;
  }, {} as Record<string, string>);

interface ProtocolRequestFormProps {
  value: ProbeRequestValue;
  onChange: (next: ProbeRequestValue) => void;
}

const ProtocolRequestForm: React.FC<ProtocolRequestFormProps> = ({ value, onChange }) => {
  const set = (patch: Partial<ProbeRequestValue>) => onChange({ ...value, ...patch });
  const isHttpFamily = value.protocol === 'Http' || value.protocol === 'Https';
  const showBody = isHttpFamily && value.method !== 'GET' && value.method !== 'HEAD';

  return (
    <Box display="flex" flexDirection="column" gap={2}>
      <Box display="flex" gap={2} flexWrap="wrap">
        <FormControl size="small" sx={{ minWidth: 120 }}>
          <InputLabel>Protocol</InputLabel>
          <Select label="Protocol" value={value.protocol} onChange={(e) => set({ protocol: e.target.value })}>
            <MenuItem value="Http">HTTP</MenuItem>
            <MenuItem value="Https">HTTPS</MenuItem>
            <MenuItem value="Dns">DNS (coming soon)</MenuItem>
            <MenuItem value="Dhcp">DHCP (coming soon)</MenuItem>
          </Select>
        </FormControl>

        {isHttpFamily && (
          <FormControl size="small" sx={{ minWidth: 100 }}>
            <InputLabel>Method</InputLabel>
            <Select label="Method" value={value.method} onChange={(e) => set({ method: e.target.value })}>
              {['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].map((m) => (
                <MenuItem key={m} value={m}>{m}</MenuItem>
              ))}
            </Select>
          </FormControl>
        )}

        <TextField
          size="small"
          label="URL"
          placeholder="https://api.example.com/path or {{baseUrl}}/path"
          value={value.url}
          onChange={(e) => set({ url: e.target.value })}
          sx={{ flex: 1, minWidth: 240 }}
        />

        <TextField
          size="small"
          label="Timeout (ms)"
          type="number"
          value={value.timeoutMs}
          onChange={(e) => set({ timeoutMs: Number(e.target.value) || 5000 })}
          sx={{ width: 130 }}
        />
      </Box>

      {!isHttpFamily && (
        <Typography variant="body2" color="text.secondary">
          {value.protocol} protocol testing is not implemented yet in this phase — fields below are disabled.
        </Typography>
      )}

      <Box>
        <Typography variant="subtitle2" gutterBottom>Query Params</Typography>
        <KeyValueEditor
          value={recordToPairs(value.queryParams)}
          onChange={(pairs) => set({ queryParams: pairsToRecord(pairs) })}
          addLabel="Add Query Param"
        />
      </Box>

      <Box>
        <Typography variant="subtitle2" gutterBottom>Headers</Typography>
        <KeyValueEditor
          value={recordToPairs(value.headers)}
          onChange={(pairs) => set({ headers: pairsToRecord(pairs) })}
          addLabel="Add Header"
        />
      </Box>

      <Box display="flex" gap={2} alignItems="center" flexWrap="wrap">
        <FormControl size="small" sx={{ minWidth: 140 }} disabled={!isHttpFamily}>
          <InputLabel>Auth Type</InputLabel>
          <Select label="Auth Type" value={value.authType} onChange={(e) => set({ authType: e.target.value })}>
            <MenuItem value="None">None</MenuItem>
            <MenuItem value="Bearer">Bearer Token</MenuItem>
            <MenuItem value="Basic">Basic (user:pass)</MenuItem>
            <MenuItem value="ApiKey">API Key</MenuItem>
          </Select>
        </FormControl>
        {value.authType !== 'None' && (
          <TextField
            size="small"
            label={value.authType === 'Basic' ? 'user:pass' : 'Value'}
            value={value.authValue || ''}
            onChange={(e) => set({ authValue: e.target.value })}
            sx={{ flex: 1, minWidth: 200 }}
            disabled={!isHttpFamily}
          />
        )}
        {value.authType === 'ApiKey' && (
          <TextField
            size="small"
            label="Header Name"
            placeholder="X-API-Key"
            value={value.authKeyName || ''}
            onChange={(e) => set({ authKeyName: e.target.value })}
            sx={{ width: 160 }}
            disabled={!isHttpFamily}
          />
        )}
      </Box>

      {showBody && (
        <Box>
          <Box display="flex" gap={2} alignItems="center" mb={1}>
            <Typography variant="subtitle2">Body</Typography>
            <FormControl size="small" sx={{ minWidth: 110 }}>
              <Select value={value.bodyType || 'json'} onChange={(e) => set({ bodyType: e.target.value })}>
                <MenuItem value="raw">raw</MenuItem>
                <MenuItem value="json">json</MenuItem>
                <MenuItem value="form">form</MenuItem>
                <MenuItem value="xml">xml</MenuItem>
              </Select>
            </FormControl>
          </Box>
          <TextField
            multiline
            minRows={6}
            fullWidth
            value={value.body || ''}
            onChange={(e) => set({ body: e.target.value })}
            placeholder='{"key": "value"}'
            InputProps={{ sx: { fontFamily: 'monospace', fontSize: '0.85rem' } }}
          />
        </Box>
      )}

      <FormControlLabel
        control={
          <Switch
            checked={value.skipTlsVerify}
            onChange={(e) => set({ skipTlsVerify: e.target.checked })}
            disabled={!isHttpFamily}
          />
        }
        label="Skip TLS certificate verification"
      />
    </Box>
  );
};

export default ProtocolRequestForm;
