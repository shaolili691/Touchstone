// src/pages/ProtocolTesting/RequestTester/RequestTester.tsx
// 主工作台：三栏抓包式界面（左：连接列表 / 中：请求构建 / 右：响应详情），底部历史条。
// 不是标准 react-admin CRUD 资源，作为 CustomRoutes 挂载。
import React, { useEffect, useState } from 'react';
import { useGetList, useCreate, useNotify, useTranslate } from 'react-admin';
import {
  Box, Button, Chip, ToggleButton, ToggleButtonGroup, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  List, ListItemButton, ListItemText, Paper, Stack, TextField, Typography,
} from '@mui/material';
import ProtocolRequestForm, { ProbeRequestValue, emptyProbeRequest } from '../../../components/ProtocolRequestForm.tsx';
import ResponseViewer, { ProbeResultValue } from '../../../components/ResponseViewer.tsx';
import { apiGet, apiPost } from '../../../services/protocolTestingApi.ts';
import MessageExchangePanel from '../../../components/MessageExchangePanel.tsx';
import { formatDateTime } from '../../../i18n/index.ts';

const statusColor: Record<string, 'success' | 'warning' | 'error' | 'default'> = {
  Online: 'success',
  Warning: 'warning',
  Offline: 'error',
  Unknown: 'default',
};

const RequestTester: React.FC = () => {
  const notify = useNotify();
  const translate = useTranslate();
  const [mode, setMode] = useState<'Http' | 'Dns' | 'Dhcp'>('Http');
  const [create] = useCreate();
  const { data: connections } = useGetList('connections', {
    pagination: { page: 1, perPage: 200 },
    sort: { field: 'id', order: 'ASC' },
  });

  const [selectedConnectionId, setSelectedConnectionId] = useState<number | null>(null);
  const [probeRequest, setProbeRequest] = useState<ProbeRequestValue>(emptyProbeRequest());
  const [result, setResult] = useState<ProbeResultValue | null>(null);
  const [sending, setSending] = useState(false);
  const [history, setHistory] = useState<any[]>([]);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveName, setSaveName] = useState('');

  const loadHistory = () => {
    apiGet('/requestTester/history?take=20').then((res) => setHistory(res?.items || [])).catch(() => {});
  };

  useEffect(() => { loadHistory(); }, []);

  const handleSelectConnection = (connection: any) => {
    setSelectedConnectionId(connection.id);
    const scheme = connection.protocol === 'Https' ? 'https' : 'http';
    const hostLooksLikeUrl = /^https?:\/\//i.test(connection.host);
    const url = hostLooksLikeUrl
      ? connection.host
      : `${scheme}://${connection.host}${connection.port ? `:${connection.port}` : ''}`;
    setProbeRequest((prev) => ({ ...prev, protocol: connection.protocol, url }));
  };

  const handleSend = async () => {
    setSending(true);
    try {
      const response = await apiPost('/requestTester/send', {
        connectionProfileId: selectedConnectionId,
        request: probeRequest,
      });
      setResult(response);
      loadHistory();
    } catch (error: any) {
      notify(`Send failed: ${error?.message || 'unknown error'}`, { type: 'error' });
      setResult({ success: false, errorMessage: error?.message || 'unknown error' });
    } finally {
      setSending(false);
    }
  };

  const handleReplayHistory = (entry: any) => {
    try {
      const req = JSON.parse(entry.requestSnapshot);
      setProbeRequest({ ...emptyProbeRequest(), ...req });
    } catch {
      // ignore malformed snapshot
    }
    try {
      const res = entry.responseSnapshot ? JSON.parse(entry.responseSnapshot) : null;
      setResult(res);
    } catch {
      setResult(null);
    }
    if (entry.connectionProfileId) setSelectedConnectionId(entry.connectionProfileId);
  };

  const handleSaveAsTestCase = async () => {
    if (!saveName || !selectedConnectionId) {
      notify('Pick a connection and enter a name first', { type: 'warning' });
      return;
    }
    try {
      await create('testCases', {
        data: {
          name: saveName,
          connectionProfileId: selectedConnectionId,
          protocolRequestSnapshot: JSON.stringify(probeRequest),
          assertions: '[]',
          extractRules: '[]',
          tags: '',
        },
      });
      notify('Saved as test case', { type: 'success' });
      setSaveDialogOpen(false);
      setSaveName('');
    } catch (error: any) {
      notify(`Save failed: ${error?.message || 'unknown error'}`, { type: 'error' });
    }
  };

  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h6" fontWeight={800} sx={{ color: '#0f172a', mb: 2 }}>{translate('menu.requestTester', { _: 'Request Tester' })}</Typography>

      <ToggleButtonGroup exclusive size="small" value={mode} onChange={(_, v) => v && setMode(v)} sx={{ mb: 2 }}>
        <ToggleButton value="Http">HTTP</ToggleButton>
        <ToggleButton value="Dns">DNS</ToggleButton>
        <ToggleButton value="Dhcp">DHCP</ToggleButton>
      </ToggleButtonGroup>

      {mode !== 'Http' && <MessageExchangePanel key={mode} protocol={mode} />}

      {mode === 'Http' && (<>
      <Box display="flex" gap={2} alignItems="flex-start">
        {/* 左栏：连接列表 */}
        <Paper variant="outlined" sx={{ width: 260, flexShrink: 0, borderRadius: '12px', overflow: 'hidden' }}>
          <Typography variant="subtitle2" sx={{ px: 2, py: 1.5, bgcolor: '#f8fafc', fontWeight: 700 }}>Connections</Typography>
          <List dense sx={{ maxHeight: 520, overflow: 'auto' }}>
            {(connections || []).map((conn: any) => (
              <ListItemButton
                key={conn.id}
                selected={conn.id === selectedConnectionId}
                onClick={() => handleSelectConnection(conn)}
              >
                <Chip size="small" color={statusColor[conn.lastStatus] || 'default'} sx={{ width: 10, height: 10, mr: 1, '& .MuiChip-label': { display: 'none' } }} />
                <ListItemText
                  primary={conn.name}
                  secondary={`${conn.protocol} · ${conn.lastLatencyMs != null ? `${conn.lastLatencyMs}ms` : '—'}`}
                />
              </ListItemButton>
            ))}
            {(connections || []).length === 0 && (
              <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>No connections yet.</Typography>
            )}
          </List>
        </Paper>

        {/* 中栏：请求构建 */}
        <Paper variant="outlined" sx={{ flex: 1, borderRadius: '12px', p: 2.5 }}>
          <ProtocolRequestForm value={probeRequest} onChange={setProbeRequest} />
          <Stack direction="row" spacing={1.5} mt={2}>
            <Button variant="contained" onClick={handleSend} disabled={sending || !probeRequest.url}>
              {sending ? <CircularProgress size={16} sx={{ mr: 1, color: '#fff' }} /> : null}
              Send
            </Button>
            <Button variant="outlined" onClick={() => setSaveDialogOpen(true)} disabled={!probeRequest.url}>
              Save as Test Case
            </Button>
          </Stack>
        </Paper>

        {/* 右栏：响应/抓包详情 */}
        <Paper variant="outlined" sx={{ width: 420, flexShrink: 0, borderRadius: '12px', p: 2.5, maxHeight: 620, overflow: 'auto' }}>
          <Typography variant="subtitle2" fontWeight={700} mb={1.5}>Response</Typography>
          <ResponseViewer result={result} />
        </Paper>
      </Box>

      {/* 底部：历史记录条 */}
      <Paper variant="outlined" sx={{ mt: 2, borderRadius: '12px', overflow: 'hidden' }}>
        <Typography variant="subtitle2" sx={{ px: 2, py: 1.5, bgcolor: '#f8fafc', fontWeight: 700 }}>History</Typography>
        <Box sx={{ display: 'flex', overflowX: 'auto', gap: 1, p: 1.5 }}>
          {history.length === 0 && <Typography variant="body2" color="text.secondary">No requests sent yet.</Typography>}
          {history.map((entry) => (
            <Chip
              key={entry.id}
              label={`${entry.status} · ${formatDateTime(entry.sentAt)} · ${entry.durationMs}ms`}
              onClick={() => handleReplayHistory(entry)}
              sx={{ cursor: 'pointer' }}
            />
          ))}
        </Box>
      </Paper>
      </>)}

      <Dialog open={saveDialogOpen} onClose={() => setSaveDialogOpen(false)}>
        <DialogTitle>Save as Test Case</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            label="Name"
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            sx={{ mt: 1, minWidth: 320 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSaveDialogOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={handleSaveAsTestCase}>Save</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default RequestTester;
