import React from 'react';
import { CreateBase, SimpleForm, TextInput, SelectInput, NumberInput, useNotify, useRedirect, useCreate, required } from "react-admin";
import Box from "@mui/material/Box";

const ConnectionCreate: React.FC = () => {
  const notify = useNotify();
  const redirect = useRedirect();
  const [create] = useCreate();

  const handleSave = async (data: any) => {
    try {
      const payload: any = {
        name: data.name,
        protocol: data.protocol || 'Http',
        host: data.host,
        port: Number(data.port) || 0,
        timeoutMs: Number(data.timeoutMs) || 5000,
        tags: data.tags,
        tlsOptions: data.tlsOptions,
        authConfig: data.authConfig,
      };
      await create('connections', { data: payload });
      notify('Connection created successfully', { type: 'success' });
      redirect('list', 'connections');
    } catch (error) {
      notify('Create failed', { type: 'error' });
    }
  };

  return (
    <CreateBase resource="connections">
      <SimpleForm sx={{ backgroundColor: '#ffffff', padding: '36px' }} onSubmit={handleSave} defaultValues={{ protocol: 'Http', timeoutMs: 5000 }}>
        <Box display="flex" flexWrap="wrap" gap={2}>
          <Box flex="1 1 48%">
            <TextInput source="name" label="Name" fullWidth validate={[required()]} />
          </Box>
          <Box flex="1 1 48%">
            <SelectInput
              source="protocol"
              label="Protocol"
              fullWidth
              validate={[required()]}
              choices={[
                { id: 'Http', name: 'HTTP' },
                { id: 'Https', name: 'HTTPS' },
                { id: 'Dns', name: 'DNS (coming soon)' },
                { id: 'Dhcp', name: 'DHCP (coming soon)' },
              ]}
            />
          </Box>
          <Box flex="1 1 48%">
            <TextInput source="host" label="Host / Base URL" fullWidth validate={[required()]} helperText="Full base URL (https://api.example.com) or bare hostname" />
          </Box>
          <Box flex="1 1 22%">
            <NumberInput source="port" label="Port" fullWidth />
          </Box>
          <Box flex="1 1 22%">
            <NumberInput source="timeoutMs" label="Timeout (ms)" fullWidth defaultValue={5000} />
          </Box>
          <Box flex="1 1 48%">
            <TextInput source="tags" label="Tags" fullWidth helperText="Comma-separated" />
          </Box>
          <Box flex="1 1 48%">
            <TextInput source="tlsOptions" label="TLS Options (JSON, optional)" fullWidth multiline minRows={2} />
          </Box>
          <Box flex="1 1 48%">
            <TextInput source="authConfig" label="Auth Config (JSON, optional)" fullWidth multiline minRows={2} />
          </Box>
        </Box>
      </SimpleForm>
    </CreateBase>
  );
};

export default ConnectionCreate;
