// R2-b: templates & fields, bug workflow, attachments, import / export, mind map (XMind), plan groups, test sets, sharing.
const fieldTypes = {
  INPUT: 'Text', TEXTAREA: 'Multi-line text', SELECT: 'Single select', MULTIPLE_SELECT: 'Multiple select', RADIO: 'Radio', CHECKBOX: 'Checkbox',
  MEMBER: 'Member', MULTIPLE_MEMBER: 'Members', DATE: 'Date', DATETIME: 'Date and time', INT: 'Integer', FLOAT: 'Number', MULTIPLE_INPUT: 'Tags',
};

const qa2 = {
  menu: { organizationTemplates: 'Templates' },
  qa: {
    history: { actions: { attach: 'Attachment added', detach: 'Attachment removed' } },
    minder: {
      enterNode: 'Enter this topic', expandTo: 'Expand level', expandLevel: 'Expand to level %{level}', fullscreen: 'Full screen', exitFullscreen: 'Exit full screen',
      drag: 'Drag canvas', locateRoot: 'Back to the central topic', shortcuts: 'Shortcuts', keys: { expand: 'Expand / collapse', edit: 'Edit topic' },
      tagModule: 'Module', tagCase: 'Case', newModule: 'New module', unplannedCase: 'Unplanned case', detail: 'Details', review: 'Review', moreCases: 'More cases (%{count})…',
      title: 'Mind map', list: 'List', newTopic: 'New topic', newCase: 'New case', addChild: 'Add child', addSibling: 'Add sibling', undo: 'Undo',
      expandAll: 'Expand all', collapseAll: 'Collapse all', zoomIn: 'Zoom in', zoomOut: 'Zoom out', fit: 'Fit to view',
      hint: 'Double-click to edit · Tab child · Enter sibling · Delete remove · drag a topic onto another to move it',
      addCase: 'Add case', addCaseHint: 'Select a module topic, then add a case under it',
      summary: '%{cases} case(s), %{topics} topic(s)', unsaved: 'Unsaved changes', discard: 'Discard',
      saved: 'Saved: %{created} created, %{updated} updated, %{removed} moved to the recycle bin',
      invalidCases: '%{count} case topic(s) have no name and will be skipped',
      removeConfirm: 'Move %{count} removed case(s) to the recycle bin?', removeHint: 'Cases deleted from the mind map go to the recycle bin and can be restored.',
    },
    import: {
      button: 'Import', title: 'Import cases', run: 'Import %{count} case(s)', template: 'Download template',
      excelTip: 'Drop an .xlsx file here or click to choose', xmindTip: 'Drop an .xmind file here or click to choose (XMind 8 and XMind 2020+)',
      target: 'Import into module', targetRoot: 'Project root', rootIsModule: 'The central topic is a module',
      skipExisting: 'Skip cases whose ID already exists', coverExisting: 'Update cases whose ID already exists',
      noCases: 'No cases found in the file.', xmindPreview: '%{count} case(s) recognised. You can edit the mind map before importing.',
      done: 'Import finished: %{created} created, %{updated} updated, %{skipped} skipped', errors: '%{count} row(s) failed', someFailed: '%{count} case(s) could not be saved',
      parseFailed: 'The file could not be read. Check the format.', noNameColumn: 'The sheet has no "Case name" column.',
    },
    export: { button: 'Export', selected: 'Export %{count} selected', done: '%{count} case(s) exported' },
    template: {
      title: 'Templates', sceneCase: 'Case template', sceneBug: 'Bug template', template: 'Template', defaultName: 'Default template',
      create: 'Create template', edit: 'Edit template', name: 'Template name', fields: 'Fields', fieldsHint: 'Fields shown in the form, in this order.',
      noFields: 'No custom fields yet', required: 'Required', defaultValue: 'Default value', addField: 'Add a field', isDefault: 'Default',
      usage: 'Used by', setDefault: 'Set as default', deleteConfirm: 'Delete template "%{name}"?',
      deleteHint: 'Items that use it switch to the default template; their field values are kept.', fieldRequired: '"%{name}" is required',
    },
    field: {
      title: 'Fields', create: 'Create field', edit: 'Edit field', name: 'Field name', type: 'Type', typeLocked: 'The type cannot be changed after the field is created.',
      options: 'Options', optionText: 'Option', addOption: 'Add option', remark: 'Remark', usedBy: 'Templates', empty: 'No custom fields yet',
      deleteConfirm: 'Delete field "%{name}"?', deleteHint: 'It is removed from every template, and all values entered for it are deleted.', types: fieldTypes,
    },
    workflow: {
      title: 'Workflow', statuses: 'Statuses', statusesHint: 'The first status is given to new bugs. End statuses (e.g. Closed) do not count as open bugs.',
      status: 'Status', initial: 'Initial', isEnd: 'End status', isEndHint: 'Bugs in an end status are not open and do not appear in to-do lists.', usage: 'Bugs',
      addStatus: 'Add status', deleteConfirm: 'Delete status "%{name}"?', deleteHint: 'Transitions from and to this status are deleted too.',
      flow: 'Transitions', flowHint: 'Tick the statuses a bug can move to from each status (rows → columns).', fromTo: 'From \\ To',
    },
    attachment: {
      title: 'Attachments', drop: 'Drop files here or click to upload', tip: 'Up to 50 MB per file', empty: 'No attachments',
      name: 'File', size: 'Size', uploaded: 'Uploaded %{name}', deleteConfirm: 'Delete attachment "%{name}"?',
    },
    collection: {
      title: 'Test set', default: 'Default set', all: 'All sets', add: 'Add test set', rename: 'Rename', moveUp: 'Move up', moveDown: 'Move down',
      deleteConfirm: 'Delete test set "%{name}"?', deleteHint: 'Its cases move to the first test set.', moveTo: 'Move to test set',
      hint: 'Cases run in test-set order. New cases are added to the selected set.',
    },
    plan: {
      createGroup: 'Create plan group', editGroup: 'Edit plan group', groupName: 'Group name', group: 'Plan group', groupHint: 'A plan group collects plans and sums up their results.',
      noGroup: 'Not in a group', groupTag: 'Group', plans: 'Plans', groups: 'Plan groups', groupEmpty: 'No plans in this group yet.',
      addPlanToGroup: 'Add plan', removeFromGroup: 'Remove from group',
      archiveGroupHint: 'The plans in the group are archived too.', deleteGroupHint: 'The plans in the group are kept and leave the group.',
    },
    share: {
      button: 'Share', title: 'Share report', validFor: 'Valid for', days: '%{count} day(s)', create: 'Create link',
      expiresAt: 'Link expires on %{date}',
    },
  },
  error: {
    field: {
      required: 'A required field is empty.', invalid: 'A field value is not valid.', invalidOption: 'A field value is not one of its options.', invalidMember: 'A field must be a project member.',
      invalidNumber: 'A field value must be a number.', invalidDate: 'A field value must be a date.', tooLong: 'A field value is too long.',
      nameRequired: 'Field name is required.', nameExists: 'A field with this name already exists.', invalidType: 'Invalid field type.', optionsRequired: 'Options are required and must be unique.', notFound: 'The field does not exist.',
    },
    template: {
      invalidScene: 'Invalid scene.', nameRequired: 'Template name is required.', nameExists: 'A template with this name already exists.', duplicateField: 'A field can be used only once.',
      notFound: 'The template does not exist.', defaultUndeletable: 'The default template cannot be deleted.',
    },
    status: {
      nameRequired: 'Status name is required.', nameExists: 'A status with this name already exists.', notFound: 'The status does not exist.', internalLocked: 'Built-in statuses cannot be deleted.',
      initialLocked: 'The initial status cannot be deleted.', inUse: 'Some bugs are still in this status.', invalidOrder: 'Invalid order.',
    },
    collection: { notFound: 'The test set does not exist.', nameRequired: 'Test set name is required.', lastOne: 'A plan needs at least one test set.', invalidOrder: 'Invalid order.' },
    attachment: {
      invalidType: 'Invalid attachment type.', empty: 'Choose a file to upload.', tooLarge: 'The file exceeds the size limit (System parameter › File size limit).', tooMany: 'At most 50 attachments per item.',
      notFound: 'The attachment does not exist.', fileMissing: 'The file is missing from storage.',
    },
    import: { empty: 'The file contains no cases.', tooMany: 'At most 5000 cases can be imported at a time.' },
    share: { expired: 'The link does not exist or has expired.' },
    plan: {
      groupNoCases: 'A plan group contains plans, not cases.', invalidType: 'Invalid plan type.', groupInGroup: 'A plan group cannot be put into another group.',
      groupNotFound: 'The plan group does not exist.', groupNoCopy: 'A plan group cannot be copied.',
    },
    case: { tooManyTags: 'At most 15 tags per case.', noAddPermission: 'You do not have permission to create cases.', invalidPriority: 'Priority must be one of P0–P3.' },
  },
};

export default qa2;
