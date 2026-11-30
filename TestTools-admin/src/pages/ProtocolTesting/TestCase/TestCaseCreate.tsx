import React, { useState } from 'react';
import {
  CreateBase, SimpleForm, TextInput, ReferenceInput, AutocompleteInput,
  useNotify, useRedirect, useCreate, required,
} from "react-admin";
import Box from "@mui/material/Box";
import { Divider, TextField, Typography } from '@mui/material';
import ProtocolRequestForm, { ProbeRequestValue, emptyProbeRequest } from '../../../components/ProtocolRequestForm.tsx';

const TestCaseCreate: React.FC = () => {
  const notify = useNotify();
  const redirect = useRedirect();
  const [create] = useCreate();

  const [probeRequest, setProbeRequest] = useState<ProbeRequestValue>(emptyProbeRequest());
  const [assertionsText, setAssertionsText] = useState('[]');
  const [extractRulesText, setExtractRulesText] = useState('[]');

  const handleSave = async (data: any) => {
    try {
      const payload: any = {
        name: data.name,
        connectionProfileId: data.connectionProfileId,
        tags: data.tags,
        protocolRequestSnapshot: JSON.stringify(probeRequest),
        assertions: assertionsText,
        extractRules: extractRulesText,
      };
      await create('testCases', { data: payload });
      notify('Test case created successfully', { type: 'success' });
      redirect('list', 'testCases');
    } catch (error) {
      notify('Create failed', { type: 'error' });
    }
  };

  return (
    <CreateBase resource="testCases">
      <SimpleForm sx={{ backgroundColor: '#ffffff', padding: '36px' }} onSubmit={handleSave}>
        <Box display="flex" flexWrap="wrap" gap={2} width="100%">
          <Box flex="1 1 48%">
            <TextInput source="name" label="Name" fullWidth validate={[required()]} />
          </Box>
          <Box flex="1 1 48%">
            <ReferenceInput source="connectionProfileId" reference="connections">
              <AutocompleteInput optionText="name" label="Connection" fullWidth validate={[required()]} />
            </ReferenceInput>
          </Box>
          <Box flex="1 1 48%">
            <TextInput source="tags" label="Tags" fullWidth helperText="Comma-separated" />
          </Box>
        </Box>

        <Divider sx={{ my: 3, width: '100%' }} />

        <Box width="100%">
          <Typography variant="subtitle1" fontWeight={700} mb={1.5}>Request</Typography>
          <ProtocolRequestForm value={probeRequest} onChange={setProbeRequest} />
        </Box>

        <Divider sx={{ my: 3, width: '100%' }} />

        <Box display="flex" flexWrap="wrap" gap={2} width="100%">
          <Box flex="1 1 48%">
            <TextField
              multiline
              minRows={4}
              fullWidth
              label="Assertions (JSON array)"
              value={assertionsText}
              onChange={(e) => setAssertionsText(e.target.value)}
              helperText='Each item: {"type":"StatusCode|Duration|BodyContains|BodyNotContains|Header|JsonPath","path":"(for Header/JsonPath)","operator":"Equals|NotEquals|Contains|NotContains|Regex|LessThanOrEqual|GreaterThanOrEqual","expectedValue":"..."}'
              InputProps={{ sx: { fontFamily: 'monospace', fontSize: '0.82rem' } }}
            />
          </Box>
          <Box flex="1 1 48%">
            <TextField
              multiline
              minRows={4}
              fullWidth
              label="Extract Rules (JSON array)"
              value={extractRulesText}
              onChange={(e) => setExtractRulesText(e.target.value)}
              helperText='Each item: {"variableName":"token","source":"Body|Header","path":"data.token"}'
              InputProps={{ sx: { fontFamily: 'monospace', fontSize: '0.82rem' } }}
            />
          </Box>
        </Box>
      </SimpleForm>
    </CreateBase>
  );
};

export default TestCaseCreate;
