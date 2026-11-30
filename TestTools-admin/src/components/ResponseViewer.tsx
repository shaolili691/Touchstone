// src/components/ResponseViewer.tsx
// Pretty/Raw/Hex 三视图 + 耗时/状态摘要。被 Request Tester 右栏、用例单次运行结果、
// TestRunReportItem 明细下钻三处复用（同一份展示组件，三处调用），对应 DESIGN.md 的设计意图。
import React, { useMemo, useState } from 'react';
import { Box, Chip, Tab, Tabs, Typography, Paper } from '@mui/material';

export interface ProbeResultValue {
  success: boolean;
  statusCode?: number | null;
  headers?: Record<string, string>;
  body?: string | null;
  durationMs?: number;
  errorMessage?: string | null;
}

const toHex = (text: string): string => {
  const bytes = new TextEncoder().encode(text);
  const lines: string[] = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const chunk = bytes.slice(i, i + 16);
    const hex = Array.from(chunk).map((b) => b.toString(16).padStart(2, '0')).join(' ');
    const ascii = Array.from(chunk).map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('');
    lines.push(`${i.toString(16).padStart(8, '0')}  ${hex.padEnd(47, ' ')}  ${ascii}`);
  }
  return lines.join('\n');
};

const tryPrettyPrint = (text: string): string => {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
};

interface ResponseViewerProps {
  result: ProbeResultValue | null;
}

const ResponseViewer: React.FC<ResponseViewerProps> = ({ result }) => {
  const [tab, setTab] = useState<'pretty' | 'raw' | 'hex'>('pretty');

  const bodyText = result?.body || '';
  const displayText = useMemo(() => {
    if (tab === 'pretty') return tryPrettyPrint(bodyText);
    if (tab === 'hex') return toHex(bodyText);
    return bodyText;
  }, [tab, bodyText]);

  if (!result) {
    return (
      <Box sx={{ p: 3, color: 'text.secondary' }}>
        <Typography variant="body2">Send a request to see the response here.</Typography>
      </Box>
    );
  }

  const statusOk = result.success && (result.statusCode ?? 0) < 400;

  return (
    <Box>
      <Box display="flex" alignItems="center" gap={1} mb={1} flexWrap="wrap">
        <Chip
          size="small"
          color={statusOk ? 'success' : 'error'}
          label={result.success ? `${result.statusCode ?? '—'}` : 'Error'}
        />
        <Typography variant="body2" color="text.secondary">{result.durationMs ?? 0} ms</Typography>
        {result.errorMessage && (
          <Typography variant="body2" color="error">{result.errorMessage}</Typography>
        )}
      </Box>

      {result.headers && Object.keys(result.headers).length > 0 && (
        <Paper variant="outlined" sx={{ p: 1.5, mb: 1.5 }}>
          <Typography variant="subtitle2" gutterBottom>Headers</Typography>
          {Object.entries(result.headers).map(([key, value]) => (
            <Typography key={key} variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.8rem' }}>
              {key}: {value}
            </Typography>
          ))}
        </Paper>
      )}

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ minHeight: 32, mb: 1 }}>
        <Tab value="pretty" label="Pretty" sx={{ minHeight: 32, py: 0.5 }} />
        <Tab value="raw" label="Raw" sx={{ minHeight: 32, py: 0.5 }} />
        <Tab value="hex" label="Hex" sx={{ minHeight: 32, py: 0.5 }} />
      </Tabs>
      <Paper variant="outlined" sx={{ p: 1.5, maxHeight: 400, overflow: 'auto' }}>
        <Typography component="pre" sx={{ fontFamily: 'monospace', fontSize: '0.78rem', whiteSpace: 'pre-wrap', m: 0 }}>
          {displayText || '(empty body)'}
        </Typography>
      </Paper>
    </Box>
  );
};

export default ResponseViewer;
