import React, { useEffect, useState } from 'react';
import {
  Edit, SimpleForm, TextInput, SelectInput, NumberInput, useNotify, useRedirect, useUpdate, useGetOne, required,
} from "react-admin";
import Box from "@mui/material/Box";
import { Button, Chip, CircularProgress, Divider, FormControl, FormControlLabel, InputLabel, MenuItem, Paper, Select, Stack, Switch, TextField, Typography } from '@mui/material';
import { useParams } from 'react-router-dom';
import { apiGet, apiPost, apiPut } from '../../../services/protocolTestingApi.ts';
import { formatDateTime } from '../../../i18n/index.ts';

const statusColor: Record<string, 'success' | 'warning' | 'error' | 'default'> = {
  Online: 'success',
  Warning: 'warning',
  Offline: 'error',
  Unknown: 'default',
};

interface HeartbeatState {
  id?: number | null;
  enabled: boolean;
  intervalSec: number;
  method: string;
  failThreshold: number;
}

const emptyHeartbeat = (): HeartbeatState => ({ id: null, enabled: false, intervalSec: 30, method: 'TCP', failThreshold: 3 });

const ConnectionEdit: React.FC = () => {
  const notify = useNotify();
  const redirect = useRedirect();
  const { id } = useParams();
  const [update] = useUpdate();
  const { data: connection, refetch } = useGetOne('connections', { id });

  const [heartbeat, setHeartbeat] = useState<HeartbeatState>(emptyHeartbeat());
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<any>(null);

  useEffect(() => {
    if (!id) return;
    apiGet(`/connections/${id}/heartbeat`)
      .then((res) => {
        if (res) {
          setHeartbeat({
            id: res.id ?? null,
            enabled: !!res.enabled,
            intervalSec: res.intervalSec ?? 30,
            method: res.method || 'TCP',
            failThreshold: res.failThreshold ?? 3,
          });
        }
      })
      .catch(() => {});
  }, [id]);

  const handleSave = async (data: any) => {
    try {
      const payload: any = {
        name: data.name,
        protocol: data.protocol,
        host: data.host,
        port: Number(data.port) || 0,
        timeoutMs: Number(data.timeoutMs) || 5000,
        tags: data.tags,
        tlsOptions: data.tlsOptions,
        authConfig: data.authConfig,
      };
      await update('connections', { id, data: payload });
      await apiPut(`/connections/${id}/heartbeat`, {
        connectionProfileId: Number(id),
        enabled: heartbeat.enabled,
        intervalSec: Number(heartbeat.intervalSec) || 30,
        method: heartbeat.method,
        failThreshold: Number(heartbeat.failThreshold) || 3,
      });
      notify('Connection updated successfully', { type: 'success' });
      redirect('list', 'connections');
    } catch (error) {
      notify('Update failed', { type: 'error' });
    }
  };

  const handleTestNow = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await apiPost(`/connections/${id}/test`);
      setTestResult(result);
      refetch();
      notify(result.success ? 'Connection reachable' : `Connection failed: ${result.errorMessage || 'unknown error'}`, {
        type: result.success ? 'success' : 'warning',
      });
    } catch (error: any) {
      notify(`Test failed: ${error?.message || 'unknown error'}`, { type: 'error' });
    } finally {
      setTesting(false);
    }
  };

  return (
    <Edit resource="connections">
      <SimpleForm sx={{ backgroundColor: '#ffffff', padding: '36px' }} onSubmit={handleSave}>
        <Box display="flex" flexWrap="wrap" gap={2}>
          <Box flex="1 1 48%">
            <TextInput source="name" label="Name" fullWidth validate={[required()]} />
          </Box>
          <Box flex="1 1 48%">
            <SelectInput
              source="protocol"
              label="Protocol"
              fullWidth
              validate={[required()]}
              choices={[
                { id: 'Http', name: 'HTTP' },
                { id: 'Https', name: 'HTTPS' },
                { id: 'Dns', name: 'DNS (coming soon)' },
                { id: 'Dhcp', name: 'DHCP (coming soon)' },
              ]}
            />
          </Box>
          <Box flex="1 1 48%">
            <TextInput source="host" label="Host / Base URL" fullWidth validate={[required()]} helperText="Full base URL (https://api.example.com) or bare hostname" />
          </Box>
          <Box flex="1 1 22%">
            <NumberInput source="port" label="Port" fullWidth />
          </Box>
          <Box flex="1 1 22%">
            <NumberInput source="timeoutMs" label="Timeout (ms)" fullWidth defaultValue={5000} />
          </Box>
          <Box flex="1 1 48%">
            <TextInput source="tags" label="Tags" fullWidth helperText="Comma-separated" />
          </Box>
          <Box flex="1 1 48%">
            <TextInput source="tlsOptions" label="TLS Options (JSON, optional)" fullWidth multiline minRows={2} />
          </Box>
          <Box flex="1 1 48%">
            <TextInput source="authConfig" label="Auth Config (JSON, optional)" fullWidth multiline minRows={2} />
          </Box>
        </Box>

        <Divider sx={{ my: 3, width: '100%' }} />

        <Paper variant="outlined" sx={{ p: 2.5, width: '100%', borderRadius: '12px' }}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={2} mb={2}>
            <Box>
              <Typography variant="subtitle1" fontWeight={700}>Status</Typography>
              <Stack direction="row" spacing={1} alignItems="center" mt={0.5}>
                <Chip size="small" color={statusColor[connection?.lastStatus] || 'default'} label={connection?.lastStatus || 'Unknown'} />
                <Typography variant="body2" color="text.secondary">
                  {connection?.lastLatencyMs != null ? `${connection.lastLatencyMs} ms` : 'no data'}
                  {connection?.lastCheckedAt ? ` · last checked ${formatDateTime(connection.lastCheckedAt)}` : ''}
                </Typography>
              </Stack>
            </Box>
            <Button variant="outlined" onClick={handleTestNow} disabled={testing}>
              {testing ? <CircularProgress size={16} sx={{ mr: 1 }} /> : null}
              Test Now
            </Button>
          </Stack>
          {testResult && (
            <Typography variant="body2" color={testResult.success ? 'success.main' : 'error.main'}>
              {testResult.success ? `Reachable (${testResult.statusCode ?? '-'}) in ${testResult.durationMs} ms` : `Failed: ${testResult.errorMessage}`}
            </Typography>
          )}
        </Paper>

        <Paper variant="outlined" sx={{ p: 2.5, width: '100%', borderRadius: '12px', mt: 2 }}>
          <Typography variant="subtitle1" fontWeight={700} mb={1.5}>Heartbeat (Configuration)</Typography>
          <Box display="flex" flexWrap="wrap" gap={2} alignItems="center">
            <FormControlLabel
              control={<Switch checked={heartbeat.enabled} onChange={(e) => setHeartbeat({ ...heartbeat, enabled: e.target.checked })} />}
              label="Enabled"
            />
            <TextField
              size="small"
              type="number"
              label="Interval (sec)"
              value={heartbeat.intervalSec}
              onChange={(e) => setHeartbeat({ ...heartbeat, intervalSec: Number(e.target.value) || 30 })}
              sx={{ width: 140 }}
            />
            <FormControl size="small" sx={{ minWidth: 160 }}>
              <InputLabel>Probe Method</InputLabel>
              <Select
                label="Probe Method"
                value={heartbeat.method}
                onChange={(e) => setHeartbeat({ ...heartbeat, method: e.target.value as string })}
              >
                <MenuItem value="TCP">TCP connect</MenuItem>
                <MenuItem value="HTTP_HEAD">HTTP HEAD</MenuItem>
                <MenuItem value="HTTP_GET">HTTP GET</MenuItem>
                <MenuItem value="DNS">DNS query</MenuItem>
              </Select>
            </FormControl>
            <TextField
              size="small"
              type="number"
              label="Fail Threshold"
              value={heartbeat.failThreshold}
              onChange={(e) => setHeartbeat({ ...heartbeat, failThreshold: Number(e.target.value) || 1 })}
              sx={{ width: 140 }}
            />
          </Box>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            No background probing loop runs yet in this phase — this configures the schedule for when that's added later; use "Test Now" above for an immediate check.
          </Typography>
        </Paper>
      </SimpleForm>
    </Edit>
  );
};

export default ConnectionEdit;
