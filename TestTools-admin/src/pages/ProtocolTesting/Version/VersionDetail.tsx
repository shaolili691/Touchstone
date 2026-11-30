import React, { useCallback, useEffect, useState } from 'react';
import {
  Edit, SimpleForm, TextInput, useNotify, useUpdate, useGetList, required, useBasename,
} from "react-admin";
import Box from "@mui/material/Box";
import {
  Autocomplete, Button, Chip, CircularProgress, Divider, IconButton, Paper, Stack, Table, TableBody,
  TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import { useNavigate, useParams } from 'react-router-dom';
import { apiGet, apiPost, apiPut, apiDelete } from '../../../services/protocolTestingApi.ts';

interface VersionParameterRow {
  id?: number | null;
  key: string;
  value: string;
}

interface VersionTestCaseRow {
  id: number;
  testCaseId: number;
  testCaseName?: string;
  sortOrder: number;
  lastRunStatus?: string | null;
  lastRunAt?: string | null;
}

const statusColor: Record<string, 'success' | 'error' | 'warning' | 'default'> = {
  Pass: 'success',
  Fail: 'error',
  Error: 'warning',
};

const VersionDetail: React.FC = () => {
  const notify = useNotify();
  const navigate = useNavigate();
  const basename = useBasename();
  const { id } = useParams();
  const [update] = useUpdate();

  const { data: globalParameters } = useGetList('globalParameters', {
    pagination: { page: 1, perPage: 200 },
    sort: { field: 'id', order: 'ASC' },
  });
  const { data: allTestCases } = useGetList('testCases', {
    pagination: { page: 1, perPage: 500 },
    sort: { field: 'id', order: 'ASC' },
  });

  const [parameters, setParameters] = useState<VersionParameterRow[]>([]);
  const [linkedCases, setLinkedCases] = useState<VersionTestCaseRow[]>([]);
  const [attachPick, setAttachPick] = useState<any>(null);
  const [running, setRunning] = useState(false);
  const [lastReport, setLastReport] = useState<any>(null);

  const loadParameters = useCallback(() => {
    if (!id) return;
    apiGet(`/versions/${id}/parameters`).then((rows) => setParameters(rows || [])).catch(() => {});
  }, [id]);

  const loadLinkedCases = useCallback(() => {
    if (!id) return;
    apiGet(`/versions/${id}/testCases`)
      .then((rows) => setLinkedCases((rows || []).slice().sort((a: any, b: any) => a.sortOrder - b.sortOrder)))
      .catch(() => {});
  }, [id]);

  useEffect(() => { loadParameters(); }, [loadParameters]);
  useEffect(() => { loadLinkedCases(); }, [loadLinkedCases]);

  const handleSaveInfo = async (data: any) => {
    try {
      await update('versions', { id, data: { name: data.name, description: data.description } });
      notify('Version updated successfully', { type: 'success' });
    } catch (error) {
      notify('Update failed', { type: 'error' });
    }
  };

  // ---- Version Parameters ----

  const handleAddParameterRow = () => {
    setParameters((prev) => [...prev, { id: null, key: '', value: '' }]);
  };

  const handleParameterFieldChange = (index: number, field: 'key' | 'value', next: string) => {
    setParameters((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: next } : row)));
  };

  const handleSaveParameterRow = async (index: number) => {
    const row = parameters[index];
    if (!row.key) {
      notify('Key is required', { type: 'warning' });
      return;
    }
    try {
      if (row.id) {
        await apiPut(`/versions/${id}/parameters/${row.id}`, { versionId: Number(id), key: row.key, value: row.value });
      } else {
        await apiPost(`/versions/${id}/parameters`, { versionId: Number(id), key: row.key, value: row.value });
      }
      notify('Parameter saved', { type: 'success' });
      loadParameters();
    } catch (error: any) {
      notify(`Save failed: ${error?.message || 'unknown error'}`, { type: 'error' });
    }
  };

  const handleDeleteParameterRow = async (index: number) => {
    const row = parameters[index];
    if (!row.id) {
      setParameters((prev) => prev.filter((_, i) => i !== index));
      return;
    }
    try {
      await apiDelete(`/versions/${id}/parameters/${row.id}`);
      loadParameters();
    } catch (error: any) {
      notify(`Delete failed: ${error?.message || 'unknown error'}`, { type: 'error' });
    }
  };

  // ---- Linked Test Cases ----

  const handleAttachTestCase = async () => {
    if (!attachPick) return;
    try {
      const nextSort = linkedCases.length > 0 ? Math.max(...linkedCases.map((c) => c.sortOrder)) + 1 : 1;
      await apiPost(`/versions/${id}/testCases`, { testCaseId: attachPick.id, sortOrder: nextSort });
      setAttachPick(null);
      loadLinkedCases();
    } catch (error: any) {
      notify(`Attach failed: ${error?.message || 'unknown error'}`, { type: 'error' });
    }
  };

  const handleDetachTestCase = async (testCaseId: number) => {
    try {
      await apiDelete(`/versions/${id}/testCases/${testCaseId}`);
      loadLinkedCases();
    } catch (error: any) {
      notify(`Detach failed: ${error?.message || 'unknown error'}`, { type: 'error' });
    }
  };

  const unattachedTestCases = (allTestCases || []).filter(
    (tc: any) => !linkedCases.some((lc) => lc.testCaseId === tc.id)
  );

  const handleRunAll = async () => {
    setRunning(true);
    setLastReport(null);
    try {
      const report = await apiPost(`/versions/${id}/run`);
      setLastReport(report);
      loadLinkedCases();
      notify(`Run complete: ${report.passCount} passed, ${report.failCount} failed, ${report.errorCount} errors`, {
        type: report.failCount || report.errorCount ? 'warning' : 'success',
      });
    } catch (error: any) {
      notify(`Run failed: ${error?.message || 'unknown error'}`, { type: 'error' });
    } finally {
      setRunning(false);
    }
  };

  return (
    <Edit resource="versions">
      <SimpleForm sx={{ backgroundColor: '#ffffff', padding: '36px' }} onSubmit={handleSaveInfo}>
        <Box display="flex" flexWrap="wrap" gap={2} width="100%">
          <Box flex="1 1 48%">
            <TextInput source="name" label="Name" fullWidth validate={[required()]} />
          </Box>
          <Box flex="1 1 48%">
            <TextInput source="description" label="Description" fullWidth />
          </Box>
        </Box>

        <Divider sx={{ my: 3, width: '100%' }} />

        <Paper variant="outlined" sx={{ p: 2.5, width: '100%', borderRadius: '12px', mb: 3 }}>
          <Typography variant="subtitle1" fontWeight={700} mb={0.5}>Global Parameters (reference)</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
            Applies to every version unless overridden below by a parameter with the same key.
          </Typography>
          <Stack direction="row" flexWrap="wrap" gap={1}>
            {(globalParameters || []).length === 0 && (
              <Typography variant="body2" color="text.secondary">No global parameters defined.</Typography>
            )}
            {(globalParameters || []).map((gp: any) => (
              <Chip key={gp.id} size="small" label={`${gp.key} = ${gp.value}`} sx={{ bgcolor: '#f1f5f9' }} />
            ))}
          </Stack>
        </Paper>

        <Paper variant="outlined" sx={{ p: 2.5, width: '100%', borderRadius: '12px', mb: 3 }}>
          <Typography variant="subtitle1" fontWeight={700} mb={1.5}>Version Parameters (override)</Typography>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Key</TableCell>
                <TableCell>Value</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {parameters.map((row, index) => (
                <TableRow key={row.id ?? `new-${index}`}>
                  <TableCell>
                    <TextField
                      size="small"
                      value={row.key}
                      onChange={(e) => handleParameterFieldChange(index, 'key', e.target.value)}
                    />
                  </TableCell>
                  <TableCell>
                    <TextField
                      size="small"
                      fullWidth
                      value={row.value}
                      onChange={(e) => handleParameterFieldChange(index, 'value', e.target.value)}
                    />
                  </TableCell>
                  <TableCell align="right">
                    <Button size="small" onClick={() => handleSaveParameterRow(index)}>Save</Button>
                    <IconButton size="small" onClick={() => handleDeleteParameterRow(index)}>
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Button size="small" startIcon={<AddIcon />} onClick={handleAddParameterRow} sx={{ mt: 1 }}>
            Add Parameter
          </Button>
        </Paper>

        <Paper variant="outlined" sx={{ p: 2.5, width: '100%', borderRadius: '12px', mb: 3 }}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1.5} flexWrap="wrap" gap={2}>
            <Typography variant="subtitle1" fontWeight={700}>Linked Test Cases (regression suite)</Typography>
            <Button variant="contained" onClick={handleRunAll} disabled={running || linkedCases.length === 0}>
              {running ? <CircularProgress size={16} sx={{ mr: 1, color: '#fff' }} /> : null}
              Run All
            </Button>
          </Stack>

          {lastReport && (
            <Box mb={2}>
              <Typography variant="body2">
                Last run: {lastReport.passCount} passed / {lastReport.failCount} failed / {lastReport.errorCount} errors
                {' — '}
                <Button size="small" onClick={() => navigate(`${basename}/testRunReports/${lastReport.id}/show`)}>
                  View report
                </Button>
              </Typography>
            </Box>
          )}

          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>#</TableCell>
                <TableCell>Test Case</TableCell>
                <TableCell>Last Run</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {linkedCases.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.sortOrder}</TableCell>
                  <TableCell>{row.testCaseName || `#${row.testCaseId}`}</TableCell>
                  <TableCell>
                    {row.lastRunStatus ? (
                      <Chip size="small" color={statusColor[row.lastRunStatus] || 'default'} label={row.lastRunStatus} />
                    ) : (
                      <Typography variant="body2" color="text.secondary">Never run</Typography>
                    )}
                  </TableCell>
                  <TableCell align="right">
                    <IconButton size="small" onClick={() => handleDetachTestCase(row.testCaseId)}>
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <Stack direction="row" spacing={1} alignItems="center" mt={2}>
            <Autocomplete
              size="small"
              options={unattachedTestCases}
              getOptionLabel={(option: any) => option?.name || ''}
              value={attachPick}
              onChange={(_, next) => setAttachPick(next)}
              sx={{ minWidth: 280 }}
              renderInput={(params) => <TextField {...params} label="Add test case" />}
            />
            <Button variant="outlined" onClick={handleAttachTestCase} disabled={!attachPick}>Attach</Button>
          </Stack>
        </Paper>
      </SimpleForm>
    </Edit>
  );
};

export default VersionDetail;
