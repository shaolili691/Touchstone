import { useDelete, useNotify, useRefresh, Confirm, Button } from 'react-admin';
import DeleteIcon from '@mui/icons-material/Delete';
import { useState } from 'react';
import { SxProps } from '@mui/material';

interface DeleteWithConfirmButtonProps {
  record: any;
  resource: string;
  sx?: SxProps;
}

/** 行内删除按钮：先确认再删除。文案走多语言；后端返回带 code 的错误时显示其译文。 */
const DeleteWithConfirmButton = ({ record, resource, sx }: DeleteWithConfirmButtonProps) => {
  const [open, setOpen] = useState(false);
  const notify = useNotify();
  const refresh = useRefresh();

  const [deleteOne, { isLoading }] = useDelete(resource, { id: record.id }, {
    onSuccess: () => {
      notify('common.deleted');
      setOpen(false);
      refresh();
    },
    onError: (error: any) => {
      if (error?.code) notify(error.message, { type: 'error' });
      else notify(error?.status === 409 ? 'common.deleteReferenced' : 'common.deleteFailed', { type: 'error' });
      setOpen(false);
    },
  });

  const handleClick = (e: any) => {
    e.stopPropagation();
    setOpen(true);
  };

  return (
    <>
      <Button label="common.delete" sx={{ textTransform: 'none', ...sx }} onClick={handleClick} disabled={isLoading}>
        <DeleteIcon />
      </Button>
      <Confirm
        isOpen={open}
        loading={isLoading}
        title="common.deleteConfirmTitle"
        content="common.deleteConfirmBody"
        onConfirm={() => deleteOne()}
        onClose={() => setOpen(false)}
      />
    </>
  );
};

export default DeleteWithConfirmButton;
