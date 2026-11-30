import React from 'react';
import { Edit, SimpleForm, TextInput, useNotify, useRedirect, useUpdate, required } from "react-admin";
import Box from "@mui/material/Box";
import { useParams } from 'react-router-dom';

const GlobalParameterEdit: React.FC = () => {
  const notify = useNotify();
  const redirect = useRedirect();
  const { id } = useParams();
  const [update] = useUpdate();

  const handleSave = async (data: any) => {
    try {
      const payload: any = { key: data.key, value: data.value, description: data.description };
      await update('globalParameters', { id: id, data: payload });
      notify('Global parameter updated successfully', { type: 'success' });
      redirect('list', 'globalParameters');
    } catch (error) {
      notify('Update failed', { type: 'error' });
    }
  };

  return (
    <Edit resource="globalParameters">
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
    </Edit>
  );
};

export default GlobalParameterEdit;
