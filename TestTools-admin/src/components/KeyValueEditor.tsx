// src/components/KeyValueEditor.tsx
import React from 'react';
import { Box, IconButton, TextField, Button } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';

export interface KeyValuePair {
  key: string;
  value: string;
}

interface KeyValueEditorProps {
  value: KeyValuePair[];
  onChange: (next: KeyValuePair[]) => void;
  keyLabel?: string;
  valueLabel?: string;
  addLabel?: string;
}

const KeyValueEditor: React.FC<KeyValueEditorProps> = ({
  value,
  onChange,
  keyLabel = 'Key',
  valueLabel = 'Value',
  addLabel = 'Add',
}) => {
  const handleRowChange = (index: number, field: 'key' | 'value', next: string) => {
    onChange(value.map((row, i) => (i === index ? { ...row, [field]: next } : row)));
  };

  const handleAdd = () => {
    onChange([...value, { key: '', value: '' }]);
  };

  const handleRemove = (index: number) => {
    onChange(value.filter((_, i) => i !== index));
  };

  return (
    <Box>
      {value.map((row, index) => (
        <Box key={index} display="flex" gap={1} alignItems="center" mb={1}>
          <TextField
            size="small"
            label={keyLabel}
            value={row.key}
            onChange={(e) => handleRowChange(index, 'key', e.target.value)}
            sx={{ flex: 1 }}
          />
          <TextField
            size="small"
            label={valueLabel}
            value={row.value}
            onChange={(e) => handleRowChange(index, 'value', e.target.value)}
            sx={{ flex: 1 }}
          />
          <IconButton size="small" onClick={() => handleRemove(index)} aria-label="remove">
            <DeleteIcon fontSize="small" />
          </IconButton>
        </Box>
      ))}
      <Button size="small" startIcon={<AddIcon />} onClick={handleAdd}>
        {addLabel}
      </Button>
    </Box>
  );
};

export default KeyValueEditor;
