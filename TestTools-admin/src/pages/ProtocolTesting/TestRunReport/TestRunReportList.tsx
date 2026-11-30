import {
  List, Datagrid, ShowButton, FunctionField, ListProps, useListContext,
} from 'react-admin';
import React from 'react';
import { Box, Chip, Paper, Stack, Typography } from '@mui/material';
import { formatDateTime } from '../../../i18n/index.ts';

const triggeredByColor: Record<string, 'default' | 'info'> = {
  Manual: 'default',
  Scheduled: 'info',
};

const statusColor: Record<string, 'default' | 'info'> = {
  Completed: 'default',
  Running: 'info',
};

const TestRunReportListHeader = () => {
  const { total } = useListContext();
  return (
    <Paper elevation={0} sx={{ mb: 2, p: 2.5, borderRadius: '14px', border: '1px solid #e5e7eb', backgroundColor: '#ffffff' }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1.5}>
        <Box>
          <Typography variant="h6" fontWeight={800} sx={{ color: '#0f172a', mb: 0.5 }}>Test Run Reports</Typography>
          <Typography variant="body2" sx={{ color: '#64748b' }}>Execution history for version regression runs and scheduled task triggers.</Typography>
        </Box>
        <Stack direction="row" spacing={1} alignItems="center">
          <Chip label={`Total Reports: ${total ?? 0}`} sx={{ height: 32, fontWeight: 700, bgcolor: '#f1f5f9', color: '#334155' }} />
        </Stack>
      </Stack>
    </Paper>
  );
};

const ActionButtons = ({ record }: { record?: any }) => {
  if (!record) return null;
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 1, width: '100%' }}>
      <ShowButton record={record} sx={{ textTransform: 'capitalize', '& span': { mr: '2px' } }} />
    </Box>
  );
};

const TestRunReportList = (props: ListProps) => (
  <List sx={{ '& .RaList-content': { p: '0 !important' } }} empty={false} {...props} actions={false}>
    <TestRunReportListHeader />
    <Paper elevation={0} sx={{ p: 0.75, borderRadius: '14px', overflow: 'visible', border: '1px solid #e5e7eb', boxShadow: '0 6px 18px rgba(15, 23, 42, 0.05)', bgcolor: '#fff' }}>
      <Datagrid
        rowClick={false}
        bulkActionButtons={false}
        sx={{
          borderRadius: '10px',
          overflow: 'hidden',
          '& .RaDatagrid-table': { tableLayout: 'fixed' },
          '& .RaDatagrid-headerCell': { textAlign: 'center', bgcolor: '#f8fafc', fontWeight: 700, color: '#334155', py: 1.25 },
          '& .RaDatagrid-rowCell': { textAlign: 'center', py: 1.1, verticalAlign: 'middle' },
          '& .RaDatagrid-headerCell:first-of-type, & .RaDatagrid-rowCell:first-of-type': { pl: 2 },
          '& .RaDatagrid-headerCell:last-of-type, & .RaDatagrid-rowCell:last-of-type': { pr: 1.5 },
          '& .RaDatagrid-row:nth-of-type(even)': { bgcolor: '#fbfdff' },
          '& .RaDatagrid-row:hover': { bgcolor: '#f8fafc' },
        }}
      >
        <FunctionField label="ID" render={(record: any) => <Chip size="small" label={`#${record?.id ?? '-'}`} sx={{ bgcolor: '#f1f5f9', color: '#334155', fontWeight: 700 }} />} />
        <FunctionField label="Version" render={(record: any) => <span>{record?.versionName || `Version #${record?.versionId}`}</span>} />
        <FunctionField label="Triggered By" render={(record: any) => (
          <Chip size="small" color={triggeredByColor[record?.triggeredBy] || 'default'} label={record?.triggeredBy || '-'} />
        )} />
        <FunctionField label="Status" render={(record: any) => (
          <Chip size="small" color={statusColor[record?.status] || 'default'} label={record?.status || '-'} />
        )} />
        <FunctionField label="Result" render={(record: any) => (
          <Typography variant="body2" component="span" sx={{ fontSize: '0.8rem' }}>
            <Box component="span" sx={{ color: '#16a34a', fontWeight: 700 }}>{record?.passCount ?? 0} passed</Box>
            {' / '}
            <Box component="span" sx={{ color: '#dc2626', fontWeight: 700 }}>{record?.failCount ?? 0} failed</Box>
            {' / '}
            <Box component="span" sx={{ color: '#d97706', fontWeight: 700 }}>{record?.errorCount ?? 0} errors</Box>
          </Typography>
        )} />
        <FunctionField label="Started" render={(record: any) => (
          <span>{record?.startedAt ? formatDateTime(record.startedAt) : '—'}</span>
        )} />
        <FunctionField label="Operations" render={(record: any) => <ActionButtons record={record} />} />
      </Datagrid>
    </Paper>
  </List>
);

export default TestRunReportList;
