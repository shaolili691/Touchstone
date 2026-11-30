import React from 'react';
import { CreateBase, SimpleForm, TextInput, useNotify, useRedirect, useCreate, required } from "react-admin";
import Box from "@mui/material/Box";

const VersionCreate: React.FC = () => {
  const notify = useNotify();
  const redirect = useRedirect();
  const [create] = useCreate();

  const handleSave = async (data: any) => {
    try {
      const payload = { name: data.name, description: data.description };
      await create('versions', { data: payload });
      notify('Version created successfully', { type: 'success' });
      redirect('list', 'versions');
    } catch (error) {
      notify('Create failed', { type: 'error' });
    }
  };

  return (
    <CreateBase resource="versions">
      <SimpleForm sx={{ backgroundColor: '#ffffff', padding: '36px' }} onSubmit={handleSave}>
        <Box display="flex" flexWrap="wrap" gap={2}>
          <Box flex="1 1 48%">
            <TextInput source="name" label="Name" fullWidth validate={[required()]} helperText='e.g. "v3.2.1-staging" or "Production"' />
          </Box>
          <Box flex="1 1 48%">
            <TextInput source="description" label="Description" fullWidth />
          </Box>
        </Box>
      </SimpleForm>
    </CreateBase>
  );
};

export default VersionCreate;
