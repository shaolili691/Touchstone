// R2-b：模板与字段、缺陷工作流、附件、导入导出、脑图（XMind）、计划组、测试集、分享。
const fieldTypes = {
  INPUT: '输入框', TEXTAREA: '多行文本', SELECT: '单选下拉', MULTIPLE_SELECT: '多选下拉', RADIO: '单选框', CHECKBOX: '复选框',
  MEMBER: '成员', MULTIPLE_MEMBER: '多个成员', DATE: '日期', DATETIME: '日期时间', INT: '整数', FLOAT: '数字', MULTIPLE_INPUT: '多值输入',
};

const qa2 = {
  menu: { organizationTemplates: '模板' },
  qa: {
    history: { actions: { attach: '添加附件', detach: '删除附件' } },
    minder: {
      enterNode: '进入当前节点', expandTo: '展开层级', expandLevel: '展开到第 %{level} 级', fullscreen: '全屏', exitFullscreen: '退出全屏',
      drag: '拖拽画布', locateRoot: '回到中心节点', shortcuts: '快捷键', keys: { expand: '展开 / 收起', edit: '编辑主题' },
      tagModule: '模块', tagCase: '用例', newModule: '新模块', unplannedCase: '未规划用例', detail: '详情', review: '评审', moreCases: '更多用例（%{count}）…',
      title: '脑图', list: '列表', newTopic: '新主题', newCase: '新用例', addChild: '添加子主题', addSibling: '添加同级主题', undo: '撤销',
      expandAll: '全部展开', collapseAll: '全部收起', zoomIn: '放大', zoomOut: '缩小', fit: '适应画布',
      hint: '双击编辑 · Tab 子主题 · Enter 同级 · Delete 删除 · 拖动主题到另一主题上可移动',
      addCase: '添加用例', addCaseHint: '选中模块主题后在其下添加用例',
      summary: '%{cases} 条用例，%{topics} 个主题', unsaved: '有未保存的修改', discard: '放弃修改',
      saved: '已保存：新建 %{created}，更新 %{updated}，移入回收站 %{removed}',
      invalidCases: '有 %{count} 个用例主题缺少名称，将被跳过',
      removeConfirm: '将 %{count} 条从脑图中删除的用例移入回收站？', removeHint: '从脑图删除的用例会进入回收站，可以恢复。',
    },
    import: {
      button: '导入', title: '导入用例', run: '导入 %{count} 条用例', template: '下载模板',
      excelTip: '拖入 .xlsx 文件，或点击选择', xmindTip: '拖入 .xmind 文件，或点击选择（支持 XMind 8 与 XMind 2020+）',
      target: '导入到模块', targetRoot: '项目根目录', rootIsModule: '中心主题作为模块',
      skipExisting: 'ID 已存在的用例跳过', coverExisting: 'ID 已存在的用例覆盖更新',
      noCases: '文件中没有找到用例。', xmindPreview: '识别到 %{count} 条用例，导入前可以直接修改脑图。',
      done: '导入完成：新建 %{created}，更新 %{updated}，跳过 %{skipped}', errors: '%{count} 行失败', someFailed: '%{count} 条用例保存失败',
      parseFailed: '无法读取文件，请检查格式。', noNameColumn: '表格中没有"用例名称"列。',
    },
    export: { button: '导出', selected: '导出选中的 %{count} 条', done: '已导出 %{count} 条用例' },
    template: {
      title: '模板', sceneCase: '用例模板', sceneBug: '缺陷模板', template: '模板', defaultName: '默认模板',
      create: '创建模板', edit: '编辑模板', name: '模板名称', fields: '字段', fieldsHint: '表单中按此顺序显示这些字段。',
      noFields: '还没有自定义字段', required: '必填', defaultValue: '默认值', addField: '添加字段', isDefault: '默认',
      usage: '使用数', setDefault: '设为默认', deleteConfirm: '确认删除模板 "%{name}" 吗？',
      deleteHint: '使用该模板的数据将改用默认模板，已填写的字段值保留。', fieldRequired: '"%{name}" 为必填项',
    },
    field: {
      title: '字段', create: '创建字段', edit: '编辑字段', name: '字段名称', type: '字段类型', typeLocked: '字段创建后类型不可修改。',
      options: '选项', optionText: '选项内容', addOption: '添加选项', remark: '备注', usedBy: '所在模板数', empty: '还没有自定义字段',
      deleteConfirm: '确认删除字段 "%{name}" 吗？', deleteHint: '字段将从所有模板中移除，已填写的值一并删除。', types: fieldTypes,
    },
    workflow: {
      title: '工作流', statuses: '状态', statusesHint: '排第一的状态是新建缺陷的初始状态；终态（如已关闭）不计入未关闭缺陷。',
      status: '状态', initial: '初始状态', isEnd: '终态', isEndHint: '处于终态的缺陷不算未关闭，也不进入待办。', usage: '缺陷数',
      addStatus: '添加状态', deleteConfirm: '确认删除状态 "%{name}" 吗？', deleteHint: '与该状态有关的流转一并删除。',
      flow: '状态流转', flowHint: '勾选每个状态（行）可以流转到的状态（列）。', fromTo: '从 \\ 到',
    },
    attachment: {
      title: '附件', drop: '拖入文件或点击上传', tip: '单个文件不超过 50 MB', empty: '暂无附件',
      name: '文件名', size: '大小', uploaded: '已上传 %{name}', deleteConfirm: '确认删除附件 "%{name}" 吗？',
    },
    collection: {
      title: '测试集', default: '默认测试集', all: '全部测试集', add: '添加测试集', rename: '重命名', moveUp: '上移', moveDown: '下移',
      deleteConfirm: '确认删除测试集 "%{name}" 吗？', deleteHint: '其中的用例将移到第一个测试集。', moveTo: '移动到测试集',
      hint: '用例按测试集顺序执行；关联用例时加入当前选中的测试集。',
    },
    plan: {
      createGroup: '创建计划组', editGroup: '编辑计划组', groupName: '计划组名称', group: '所属计划组', groupHint: '计划组用来汇总多个计划的执行情况。',
      noGroup: '不加入计划组', groupTag: '计划组', plans: '计划', groups: '计划组', groupEmpty: '计划组里还没有计划。',
      addPlanToGroup: '添加计划', removeFromGroup: '移出计划组',
      archiveGroupHint: '组内计划将一并归档。', deleteGroupHint: '组内计划会保留并移出计划组。',
    },
    share: {
      button: '分享', title: '分享报告', validFor: '有效期', days: '%{count} 天', create: '生成链接',
      expiresAt: '链接将于 %{date} 失效',
    },
  },
  error: {
    field: {
      required: '有必填字段未填写。', invalid: '字段值不合法。', invalidOption: '字段值不在可选项中。', invalidMember: '字段值必须是项目成员。',
      invalidNumber: '字段值必须是数字。', invalidDate: '字段值必须是日期。', tooLong: '字段值过长。',
      nameRequired: '请填写字段名称。', nameExists: '已有同名字段。', invalidType: '字段类型无效。', optionsRequired: '请填写选项，且不能重复。', notFound: '字段不存在。',
    },
    template: {
      invalidScene: '场景无效。', nameRequired: '请填写模板名称。', nameExists: '已有同名模板。', duplicateField: '同一字段在模板中只能出现一次。',
      notFound: '模板不存在。', defaultUndeletable: '默认模板不能删除。',
    },
    status: {
      nameRequired: '请填写状态名称。', nameExists: '已有同名状态。', notFound: '状态不存在。', internalLocked: '内置状态不能删除。',
      initialLocked: '初始状态不能删除。', inUse: '仍有缺陷处于该状态。', invalidOrder: '顺序无效。',
    },
    collection: { notFound: '测试集不存在。', nameRequired: '请填写测试集名称。', lastOne: '计划至少需要一个测试集。', invalidOrder: '顺序无效。' },
    attachment: {
      invalidType: '附件类型无效。', empty: '请选择要上传的文件。', tooLarge: '文件超过大小限制（系统参数 › 文件大小限制）。', tooMany: '每项最多 50 个附件。',
      notFound: '附件不存在。', fileMissing: '存储中找不到该文件。',
    },
    import: { empty: '文件中没有用例。', tooMany: '一次最多导入 5000 条用例。' },
    share: { expired: '链接不存在或已失效。' },
    plan: {
      groupNoCases: '计划组只包含计划，不直接关联用例。', invalidType: '计划类型无效。', groupInGroup: '计划组不能放进另一个计划组。',
      groupNotFound: '计划组不存在。', groupNoCopy: '计划组不能复制。',
    },
    case: { tooManyTags: '每条用例最多 15 个标签。', noAddPermission: '你没有创建用例的权限。', invalidPriority: '用例等级必须是 P0–P3。' },
  },
};

export default qa2;
