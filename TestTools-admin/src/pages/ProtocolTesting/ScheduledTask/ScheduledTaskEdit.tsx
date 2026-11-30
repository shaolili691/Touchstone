import React, { useState } from 'react';
import {
  Edit, SimpleForm, TextInput, BooleanInput, ReferenceInput, AutocompleteInput,
  useNotify, useRedirect, useUpdate, required,
} from "react-admin";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import { useParams } from 'react-router-dom';
import { apiPost } from "../../../services/protocolTestingApi.ts";

const ScheduledTaskEdit: React.FC = () => {
  const notify = useNotify();
  const redirect = useRedirect();
  const { id } = useParams();
  const [update] = useUpdate();
  const [running, setRunning] = useState(false);

  const handleSave = async (data: any) => {
    try {
      const payload: any = {
        name: data.name,
        versionId: data.versionId,
        cronExpression: data.cronExpression,
        enabled: data.enabled,
        failureNotify: data.failureNotify,
      };
      await update('scheduledTasks', { id: id, data: payload });
      notify('Scheduled task updated successfully', { type: 'success' });
      redirect('list', 'scheduledTasks');
    } catch (error) {
      notify('Update failed', { type: 'error' });
    }
  };

  const handleRunNow = async () => {
    setRunning(true);
    try {
      const result: any = await apiPost(`/scheduledTasks/${id}/run`);
      notify(`Run complete: ${result.passCount} passed, ${result.failCount} failed, ${result.errorCount} errors`, { type: 'success' });
    } catch (error: any) {
      notify('Run failed: ' + (error?.message || 'unknown error'), { type: 'error' });
    } finally {
      setRunning(false);
    }
  };

  return (
    <Edit resource="scheduledTasks">
      <>
        <SimpleForm sx={{ backgroundColor: '#ffffff', padding: '36px' }} onSubmit={handleSave}>
          <Box display="flex" flexWrap="wrap" gap={2}>
            <Box flex="1 1 48%">
              <TextInput source="name" label="Name" fullWidth validate={[required()]} />
            </Box>
            <Box flex="1 1 48%">
              <ReferenceInput source="versionId" reference="versions">
                <AutocompleteInput optionText="name" label="Version" fullWidth validate={[required()]} />
              </ReferenceInput>
            </Box>
            <Box flex="1 1 48%">
              <TextInput
                source="cronExpression"
                label="Cron Expression"
                fullWidth
                validate={[required()]}
                helperText='Standard 5/6-field cron, e.g. "0 0 2 * * ?" = daily at 02:00. Not evaluated automatically yet — use Run Now.'
              />
            </Box>
            <Box flex="1 1 48%">
              <BooleanInput source="enabled" label="Enabled" defaultValue={true} />
            </Box>
            <Box flex="1 1 100%">
              <TextInput source="failureNotify" label="Failure Notify (JSON, optional)" fullWidth multiline minRows={2} />
            </Box>
          </Box>
        </SimpleForm>
        <Box sx={{ backgroundColor: '#ffffff', px: '36px', pb: '36px' }}>
          <Button variant="outlined" onClick={handleRunNow} disabled={running}>
            Run Now
            {running && <CircularProgress size={16} sx={{ ml: 1 }} />}
          </Button>
        </Box>
      </>
    </Edit>
  );
};

export default ScheduledTaskEdit;
