import React from 'react';
import { CreateBase, SimpleForm, TextInput, useNotify, useRedirect, useCreate, required } from "react-admin";
import Box from "@mui/material/Box";

const GlobalParameterCreate: React.FC = () => {
  const notify = useNotify();
  const redirect = useRedirect();
  const [create] = useCreate();

  const handleSave = async (data: any) => {
    try {
      const payload: any = { key: data.key, value: data.value, description: data.description };
      await create('globalParameters', { data: payload });
      notify('Global parameter created successfully', { type: 'success' });
      redirect('list', 'globalParameters');
    } catch (error) {
      notify('Create failed', { type: 'error' });
    }
  };

  return (
    <CreateBase resource="globalParameters">
      <SimpleForm sx={{ backgroundColor: '#ffffff', padding: '36px' }} onSubmit={handleSave}>
        <Box display="flex" flexWrap="wrap" gap={2}>
          <Box flex="1 1 48%">
            <TextInput source="key" label="Key" fullWidth validate={[required()]} />
          </Box>
          <Box flex="1 1 48%">
            <TextInput source="value" label="Value" fullWidth multiline minRows={2} validate={[required()]} />
          </Box>
          <Box flex="1 1 100%">
            <TextInput source="description" label="Description" fullWidth />
          </Box>
        </Box>
      </SimpleForm>
    </CreateBase>
  );
};

export default GlobalParameterCreate;
