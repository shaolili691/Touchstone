import React from 'react';
import {
  CreateBase, SimpleForm, TextInput, BooleanInput, ReferenceInput, AutocompleteInput,
  useNotify, useRedirect, useCreate, required,
} from "react-admin";
import Box from "@mui/material/Box";

const ScheduledTaskCreate: React.FC = () => {
  const notify = useNotify();
  const redirect = useRedirect();
  const [create] = useCreate();

  const handleSave = async (data: any) => {
    try {
      const payload: any = {
        name: data.name,
        versionId: data.versionId,
        cronExpression: data.cronExpression,
        enabled: data.enabled,
        failureNotify: data.failureNotify,
      };
      await create('scheduledTasks', { data: payload });
      notify('Scheduled task created successfully', { type: 'success' });
      redirect('list', 'scheduledTasks');
    } catch (error) {
      notify('Create failed', { type: 'error' });
    }
  };

  return (
    <CreateBase resource="scheduledTasks">
      <SimpleForm sx={{ backgroundColor: '#ffffff', padding: '36px' }} onSubmit={handleSave} defaultValues={{ enabled: true }}>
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
    </CreateBase>
  );
};

export default ScheduledTaskCreate;
