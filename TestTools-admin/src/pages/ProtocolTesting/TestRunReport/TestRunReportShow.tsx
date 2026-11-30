import React, { useEffect, useState } from 'react';
import { Show, useRecordContext } from 'react-admin';
import {
  Accordion, AccordionDetails, AccordionSummary, Box, Chip, Paper, Stack, Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CancelIcon from '@mui/icons-material/Cancel';
import { useParams } from 'react-router-dom';
import ResponseViewer, { ProbeResultValue } from '../../../components/ResponseViewer.tsx';
import { apiGet } from '../../../services/protocolTestingApi.ts';
import { formatDateTime } from '../../../i18n/index.ts';

const statusColor: Record<string, 'success' | 'error' | 'warning' | 'default'> = {
  Pass: 'success',
  Fail: 'error',
  Error: 'warning',
};

const triggeredByColor: Record<string, 'default' | 'info'> = {
  Manual: 'default',
  Scheduled: 'info',
};

const reportStatusColor: Record<string, 'default' | 'info'> = {
  Completed: 'default',
  Running: 'info',
};

const ReportItemRow: React.FC<{ item: any }> = ({ item }) => {
  let response: ProbeResultValue | null = null;
  if (item.responseSnapshot) {
    try {
      response = JSON.parse(item.responseSnapshot);
    } catch {
      response = null;
    }
  }

  let assertionResults: any[] = [];
  if (item.assertionResults) {
    try {
      assertionResults = JSON.parse(item.assertionResults) || [];
    } catch {
      assertionResults = [];
    }
  }

  return (
    <Accordion disableGutters>
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Stack direction="row" spacing={1.5} alignItems="center" width="100%">
          <Typography sx={{ flex: 1, fontWeight: 600 }}>{item.testCaseName || `Test Case #${item.testCaseId}`}</Typography>
          <Chip size="small" color={statusColor[item.status] || 'default'} label={item.status || '-'} />
          <Typography variant="body2" color="text.secondary">{item.durationMs != null ? `${item.durationMs} ms` : '—'}</Typography>
        </Stack>
      </AccordionSummary>
      <AccordionDetails>
        {item.errorMessage && (
          <Typography variant="body2" color="error" mb={2}>{item.errorMessage}</Typography>
        )}

        <Typography variant="subtitle2" fontWeight={700} mb={1}>Response</Typography>
        <ResponseViewer result={response} />

        {assertionResults.length > 0 && (
          <Box mt={2}>
            <Typography variant="subtitle2" fontWeight={700} mb={1}>Assertion Results</Typography>
            <Stack spacing={1}>
              {assertionResults.map((assertion: any, index: number) => (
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
          </Box>
        )}
      </AccordionDetails>
    </Accordion>
  );
};

const TestRunReportShowContent: React.FC = () => {
  const record = useRecordContext();
  const { id } = useParams();
  const [items, setItems] = useState<any[]>([]);

  useEffect(() => {
    if (!id) return;
    apiGet(`/testRunReports/${id}/items`).then((res) => setItems(res?.items || [])).catch(() => {});
  }, [id]);

  if (!record) return null;

  return (
    <Box sx={{ p: 3 }}>
      <Paper elevation={0} sx={{ mb: 2, p: 2.5, borderRadius: '14px', border: '1px solid #e5e7eb', backgroundColor: '#ffffff' }}>
        <Typography variant="h6" fontWeight={800} sx={{ color: '#0f172a', mb: 0.5 }}>
          Test Run Report #{record.id} — {record.versionName || `Version #${record.versionId}`}
        </Typography>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" mt={1.5}>
          <Chip size="small" color={reportStatusColor[record.status] || 'default'} label={record.status || '-'} />
          <Chip size="small" color={triggeredByColor[record.triggeredBy] || 'default'} label={record.triggeredBy || '-'} />
          <Chip size="small" label={`Total: ${record.totalCount ?? 0}`} sx={{ bgcolor: '#f1f5f9', color: '#334155', fontWeight: 700 }} />
          <Chip size="small" label={`Pass: ${record.passCount ?? 0}`} sx={{ bgcolor: '#dcfce7', color: '#166534', fontWeight: 700 }} />
          <Chip size="small" label={`Fail: ${record.failCount ?? 0}`} sx={{ bgcolor: '#fee2e2', color: '#991b1b', fontWeight: 700 }} />
          <Chip size="small" label={`Error: ${record.errorCount ?? 0}`} sx={{ bgcolor: '#fef3c7', color: '#92400e', fontWeight: 700 }} />
        </Stack>
        <Typography variant="body2" color="text.secondary" mt={1.5}>
          Started {record.startedAt ? formatDateTime(record.startedAt) : '—'}
          {' · '}
          Finished {record.finishedAt ? formatDateTime(record.finishedAt) : '—'}
        </Typography>
      </Paper>

      <Paper elevation={0} sx={{ borderRadius: '14px', border: '1px solid #e5e7eb', overflow: 'hidden' }}>
        {items.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ p: 2.5 }}>No test case results for this report.</Typography>
        )}
        {items.map((item) => (
          <ReportItemRow key={item.id} item={item} />
        ))}
      </Paper>
    </Box>
  );
};

const TestRunReportShow: React.FC = () => (
  <Show resource="testRunReports" actions={false} component="div">
    <TestRunReportShowContent />
  </Show>
);

export default TestRunReportShow;
