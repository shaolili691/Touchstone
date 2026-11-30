import React, { useEffect, useState } from 'react';
import {
  Edit, SimpleForm, TextInput, ReferenceInput, AutocompleteInput,
  useNotify, useRedirect, useUpdate, useGetOne, required,
} from "react-admin";
import Box from "@mui/material/Box";
import {
  Button, Chip, CircularProgress, Divider, Paper, Stack, TextField, Typography,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CancelIcon from '@mui/icons-material/Cancel';
import { useParams } from 'react-router-dom';
import ProtocolRequestForm, { ProbeRequestValue, emptyProbeRequest } from '../../../components/ProtocolRequestForm.tsx';
import ResponseViewer, { ProbeResultValue } from '../../../components/ResponseViewer.tsx';
import { apiPost } from '../../../services/protocolTestingApi.ts';
import MessageExchangePanel, { MessageCasePayload } from '../../../components/MessageExchangePanel.tsx';

const runStatusColor: Record<string, 'success' | 'error' | 'warning' | 'default'> = {
  Pass: 'success',
  Fail: 'error',
  Error: 'warning',
};

// DNS / DHCP 用例：用两栏报文面板编辑（design.md §5.4.4）；HTTP 用例沿用下面的表单。
const MessageCaseEdit: React.FC<{ record: any }> = ({ record }) => {
  const notify = useNotify();
  const redirect = useRedirect();
  const [update] = useUpdate();
  const [name, setName] = useState<string>(record.name || '');
  const parse = (s: string | null | undefined, fallback: any) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };
  // 断言/提取以任一大小写保存过：统一成面板使用的小驼峰
  const lower = (rows: any[]) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.charAt(0).toLowerCase() + k.slice(1), v])));

  const save = async (p: MessageCasePayload) => {
    try {
      await update('testCases', {
        id: record.id,
        data: {
          name, protocol: record.protocol, tags: record.tags, connectionProfileId: null, protocolRequestSnapshot: '{}',
          requestSpec: JSON.stringify(p.spec), assertions: JSON.stringify(p.assertions), extractRules: JSON.stringify(p.extractRules),
        },
      }, { returnPromise: true });
      notify('Test case updated successfully', { type: 'success' });
      redirect('list', 'testCases');
    } catch (e: any) {
      notify(e?.message || 'Update failed', { type: 'error' });
    }
  };

  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h6" fontWeight={800} sx={{ mb: 2 }}>{record.protocol}</Typography>
      <TextField size="small" label="Name" value={name} onChange={(e) => setName(e.target.value)} sx={{ mb: 2, minWidth: 360 }} />
      <MessageExchangePanel
        protocol={record.protocol}
        initial={{ spec: parse(record.requestSpec, {}), assertions: lower(parse(record.assertions, [])) as any, extractRules: lower(parse(record.extractRules, [])) as any }}
        onSave={save}
      />
    </Box>
  );
};

const TestCaseEdit: React.FC = () => {
  const { id } = useParams();
  const { data: record, isLoading } = useGetOne('testCases', { id });
  if (isLoading || !record) return null;
  if (record.protocol === 'Dns' || record.protocol === 'Dhcp') return <MessageCaseEdit key={record.id} record={record} />;
  return <HttpTestCaseEdit />;
};

const HttpTestCaseEdit: React.FC = () => {
  const notify = useNotify();
  const redirect = useRedirect();
  const { id } = useParams();
  const [update] = useUpdate();
  const { data: record } = useGetOne('testCases', { id });

  const [probeRequest, setProbeRequest] = useState<ProbeRequestValue>(emptyProbeRequest());
  const [assertionsText, setAssertionsText] = useState('[]');
  const [extractRulesText, setExtractRulesText] = useState('[]');

  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<any>(null);

  useEffect(() => {
    if (!record) return;
    try {
      setProbeRequest(record.protocolRequestSnapshot ? { ...emptyProbeRequest(), ...JSON.parse(record.protocolRequestSnapshot) } : emptyProbeRequest());
    } catch {
      setProbeRequest(emptyProbeRequest());
    }
    setAssertionsText(record.assertions || '[]');
    setExtractRulesText(record.extractRules || '[]');
  }, [record]);

  const handleSave = async (data: any) => {
    try {
      const payload: any = {
        name: data.name,
        connectionProfileId: data.connectionProfileId,
        tags: data.tags,
        protocolRequestSnapshot: JSON.stringify(probeRequest),
        assertions: assertionsText,
        extractRules: extractRulesText,
      };
      await update('testCases', { id, data: payload });
      notify('Test case updated successfully', { type: 'success' });
      redirect('list', 'testCases');
    } catch (error) {
      notify('Update failed', { type: 'error' });
    }
  };

  const handleRun = async () => {
    setRunning(true);
    setRunResult(null);
    try {
      const result = await apiPost(`/testCases/${id}/run`);
      setRunResult(result);
    } catch (error: any) {
      notify('Run failed: ' + (error?.message || 'unknown'), { type: 'error' });
    } finally {
      setRunning(false);
    }
  };

  let runResponse: ProbeResultValue | null = null;
  if (runResult?.responseSnapshot) {
    try {
      runResponse = JSON.parse(runResult.responseSnapshot);
    } catch {
      runResponse = null;
    }
  }

  let runAssertionResults: any[] = [];
  if (runResult?.assertionResults) {
    try {
      runAssertionResults = JSON.parse(runResult.assertionResults) || [];
    } catch {
      runAssertionResults = [];
    }
  }

  return (
    <Edit resource="testCases">
      <>
        <SimpleForm sx={{ backgroundColor: '#ffffff', padding: '36px' }} onSubmit={handleSave}>
          <Box display="flex" flexWrap="wrap" gap={2} width="100%">
            <Box flex="1 1 48%">
              <TextInput source="name" label="Name" fullWidth validate={[required()]} />
            </Box>
            <Box flex="1 1 48%">
              <ReferenceInput source="connectionProfileId" reference="connections">
                <AutocompleteInput optionText="name" label="Connection" fullWidth validate={[required()]} />
              </ReferenceInput>
            </Box>
            <Box flex="1 1 48%">
              <TextInput source="tags" label="Tags" fullWidth helperText="Comma-separated" />
            </Box>
          </Box>

          <Divider sx={{ my: 3, width: '100%' }} />

          <Box width="100%">
            <Typography variant="subtitle1" fontWeight={700} mb={1.5}>Request</Typography>
            <ProtocolRequestForm value={probeRequest} onChange={setProbeRequest} />
          </Box>

          <Divider sx={{ my: 3, width: '100%' }} />

          <Box display="flex" flexWrap="wrap" gap={2} width="100%">
            <Box flex="1 1 48%">
              <TextField
                multiline
                minRows={4}
                fullWidth
                label="Assertions (JSON array)"
                value={assertionsText}
                onChange={(e) => setAssertionsText(e.target.value)}
                helperText='Each item: {"type":"StatusCode|Duration|BodyContains|BodyNotContains|Header|JsonPath","path":"(for Header/JsonPath)","operator":"Equals|NotEquals|Contains|NotContains|Regex|LessThanOrEqual|GreaterThanOrEqual","expectedValue":"..."}'
                InputProps={{ sx: { fontFamily: 'monospace', fontSize: '0.82rem' } }}
              />
            </Box>
            <Box flex="1 1 48%">
              <TextField
                multiline
                minRows={4}
                fullWidth
                label="Extract Rules (JSON array)"
                value={extractRulesText}
                onChange={(e) => setExtractRulesText(e.target.value)}
                helperText='Each item: {"variableName":"token","source":"Body|Header","path":"data.token"}'
                InputProps={{ sx: { fontFamily: 'monospace', fontSize: '0.82rem' } }}
              />
            </Box>
          </Box>
        </SimpleForm>

        <Box sx={{ backgroundColor: '#ffffff', px: '36px', pb: '36px' }}>
          <Divider sx={{ mb: 3 }} />
          <Stack direction="row" alignItems="center" spacing={1.5} mb={2}>
            <Button variant="outlined" onClick={handleRun} disabled={running}>
              {running ? <CircularProgress size={16} sx={{ mr: 1 }} /> : null}
              Run
            </Button>
            {runResult?.status && (
              <Chip size="small" color={runStatusColor[runResult.status] || 'default'} label={runResult.status} />
            )}
            {runResult?.durationMs != null && (
              <Typography variant="body2" color="text.secondary">{runResult.durationMs} ms</Typography>
            )}
          </Stack>

          {runResult?.errorMessage && (
            <Typography variant="body2" color="error" mb={2}>{runResult.errorMessage}</Typography>
          )}

          {runResult && (
            <Paper variant="outlined" sx={{ p: 2.5, borderRadius: '12px', mb: 2 }}>
              <Typography variant="subtitle2" fontWeight={700} mb={1.5}>Response</Typography>
              <ResponseViewer result={runResponse} />
            </Paper>
          )}

          {runResult && runAssertionResults.length > 0 && (
            <Paper variant="outlined" sx={{ p: 2.5, borderRadius: '12px' }}>
              <Typography variant="subtitle2" fontWeight={700} mb={1.5}>Assertion Results</Typography>
              <Stack spacing={1}>
                {runAssertionResults.map((assertion: any, index: number) => (
                  <Stack key={index} direction="row" spacing={1} alignItems="center">
                    {assertion.passed
                      ? <CheckCircleIcon fontSize="small" color="success" />
                      : <CancelIcon fontSize="small" color="error" />}
                    <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.82rem' }}>
                      {assertion.type}{assertion.path ? ` (${assertion.path})` : ''} — expected: {String(assertion.expectedValue)}, actual: {String(assertion.actualValue)}
                      {assertion.message ? ` — ${assertion.message}` : ''}
                    </Typography>
                  </Stack>
                ))}
              </Stack>
            </Paper>
          )}
        </Box>
      </>
    </Edit>
  );
};

export default TestCaseEdit;
