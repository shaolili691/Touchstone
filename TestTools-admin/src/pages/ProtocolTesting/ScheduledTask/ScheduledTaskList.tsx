import {
  List, Datagrid, TextField, EditButton, CreateButton, FunctionField, ListProps, BulkDeleteButton, useListContext,
} from 'react-admin';
import React from 'react';
import { Box, Chip, Paper, Stack, Typography } from '@mui/material';
import DeleteWithConfirmButton from "../../../components/DeleteWithConfirmButton.tsx";
import { formatDateTime } from '../../../i18n/index.ts';

const ScheduledTaskListHeader = () => {
  const { total } = useListContext();
  return (
    <Paper elevation={0} sx={{ mb: 2, p: 2.5, borderRadius: '14px', border: '1px solid #e5e7eb', backgroundColor: '#ffffff' }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1.5}>
        <Box>
          <Typography variant="h6" fontWeight={800} sx={{ color: '#0f172a', mb: 0.5 }}>Scheduled Tasks</Typography>
          <Typography variant="body2" sx={{ color: '#64748b' }}>Cron-configured batch runs of a version's linked test cases. No automatic dispatcher runs yet in this phase — use "Run Now" to trigger manually.</Typography>
        </Box>
        <Stack direction="row" spacing={1} alignItems="center">
          <Chip label={`Total Tasks: ${total ?? 0}`} sx={{ height: 32, fontWeight: 700, bgcolor: '#f1f5f9', color: '#334155' }} />
          <CreateButton label="New Scheduled Task" sx={{ px: 2, height: 34, borderRadius: '10px', fontWeight: 700, backgroundColor: '#0f172a', color: '#fff', '&:hover': { backgroundColor: '#111827' }, '& .MuiButton-startIcon, & .MuiSvgIcon-root': { color: '#fff' } }} />
        </Stack>
      </Stack>
    </Paper>
  );
};

const ActionButtons = ({ record }: { record?: any }) => {
  if (!record) return null;
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 1, width: '100%' }}>
      <EditButton record={record} sx={{ textTransform: 'capitalize', '& span': { mr: '2px' } }} />
      <DeleteWithConfirmButton record={record} resource="scheduledTasks" />
    </Box>
  );
};

const ScheduledTaskList = (props: ListProps) => (
  <List sx={{ '& .RaList-content': { p: '0 !important' } }} empty={false} {...props} actions={false}>
    <ScheduledTaskListHeader />
    <Paper elevation={0} sx={{ p: 0.75, borderRadius: '14px', overflow: 'visible', border: '1px solid #e5e7eb', boxShadow: '0 6px 18px rgba(15, 23, 42, 0.05)', bgcolor: '#fff' }}>
      <Datagrid rowClick={false} isRowSelectable={() => true} bulkActionButtons={<BulkDeleteButton label="Batch Delete" />} sx={{ borderRadius: '10px', overflow: 'hidden', '& .RaDatagrid-table': { tableLayout: 'fixed' }, '& .RaDatagrid-headerCell': { textAlign: 'center', bgcolor: '#f8fafc', fontWeight: 700, color: '#334155', py: 1.25 }, '& .RaDatagrid-rowCell': { textAlign: 'center', py: 1.1, verticalAlign: 'middle' }, '& .RaDatagrid-headerCell:first-of-type, & .RaDatagrid-rowCell:first-of-type': { pl: 2 }, '& .RaDatagrid-headerCell:last-of-type, & .RaDatagrid-rowCell:last-of-type': { pr: 1.5 }, '& .RaDatagrid-headerCell.MuiTableCell-paddingCheckbox': { pr: '25px !important' }, '& .RaDatagrid-row:nth-of-type(even)': { bgcolor: '#fbfdff' }, '& .RaDatagrid-row:hover': { bgcolor: '#f8fafc' } }}>
        <FunctionField label="ID" render={(record: any) => <Chip size="small" label={`#${record?.id ?? '-'}`} sx={{ bgcolor: '#f1f5f9', color: '#334155', fontWeight: 700 }} />} />
        <FunctionField label="Name" render={(record: any) => <Chip size="small" label={record?.name || '-'} sx={{ fontWeight: 700, bgcolor: '#f1f5f9', color: '#334155' }} />} />
        <TextField source="cronExpression" label="Cron" />
        <FunctionField label="Enabled" render={(record: any) => (
          <Chip
            size="small"
            label={record?.enabled ? 'Enabled' : 'Disabled'}
            sx={{
              fontWeight: 700,
              bgcolor: record?.enabled ? '#dcfce7' : '#f1f5f9',
              color: record?.enabled ? '#166534' : '#64748b',
            }}
          />
        )} />
        <FunctionField label="Last Run" render={(record: any) => (
          <span>{record?.lastRunAt ? formatDateTime(record.lastRunAt) : 'Never'}</span>
        )} />
        <FunctionField label="Operations" render={(record: any) => <ActionButtons record={record} />} />
      </Datagrid>
    </Paper>
  </List>
);

export default ScheduledTaskList;
