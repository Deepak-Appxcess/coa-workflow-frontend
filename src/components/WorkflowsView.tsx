"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { Card, Button, Table, Space, Tag, Row, Col, Modal, Form, Input, Select, Dropdown, App } from 'antd';
import {
  PlusOutlined,
  ArrowLeftOutlined,
  ArrowRightOutlined,
  BranchesOutlined,
  SettingOutlined,
  EditOutlined,
  DeleteOutlined,
  SaveOutlined,
  CheckOutlined,
  CloseOutlined,
  NodeIndexOutlined,
  MoreOutlined
} from '@ant-design/icons';
import { 
  ReactFlow, 
  Background, 
  Controls, 
  MiniMap,
  MarkerType,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  reconnectEdge,
  Connection,
  Edge as FlowEdge,
  Node as FlowNode,
  Handle,
  Position,
  NodeProps
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { StageDepartment, Workflow, WorkflowStage } from '../data/mockData';
import { workflowsApi, WorkflowStageInput } from '../lib/services';
import { ApiError } from '../lib/api';
import { WorkflowProgressView } from './WorkflowProgressView';

type StageNodeData = {
  name: string;
  approvalRule: string;
  assignedRoles: string[];
  assignedDepartments?: StageDepartment[];
  agendaCount?: number;
  isActive?: boolean;
  editLabel?: string;
  editRule?: string;
  editRoles?: string[];
  editDepts?: StageDepartment[];
  setEditLabel?: (val: string) => void;
  setEditRule?: (val: any) => void;
  setEditRoles?: (val: string[]) => void;
  setEditDepts?: (val: StageDepartment[]) => void;
  handleSaveInlineEdit?: (id: string) => void;
  handleDeleteInlineNode?: (id: string) => void;
  setActiveStageId?: (id: string | null) => void;
  isAdmin?: boolean;
};

const StageNodeComponent: React.FC<NodeProps & { data: StageNodeData }> = ({ data, id, selected }) => {
  const { departments } = useApp();

  const {
    name,
    approvalRule,
    assignedRoles,
    assignedDepartments,
    agendaCount,
    isActive,
    editLabel,
    editRule,
    editRoles,
    editDepts,
    setEditLabel,
    setEditRule,
    setEditRoles,
    setEditDepts,
    handleSaveInlineEdit,
    handleDeleteInlineNode,
    setActiveStageId,
    isAdmin
  } = data;

  const currentDepts = editDepts || [];

  // Departments not yet added to this stage (offered in the "Add department" picker).
  const availableDeptOptions = React.useMemo(
    () =>
      departments
        .filter(d => !currentDepts.some(e => e.departmentId === d.id))
        .map(d => ({ value: d.id, label: `${d.name} (${d.code})` })),
    [departments, currentDepts]
  );

  const addDept = (deptId: string) => {
    if (!deptId || !setEditDepts) return;
    setEditDepts([...currentDepts, { departmentId: deptId, memberIds: [] }]);
  };
  const removeDept = (deptId: string) => {
    setEditDepts && setEditDepts(currentDepts.filter(d => d.departmentId !== deptId));
  };
  const setDeptMembers = (deptId: string, memberIds: string[]) => {
    setEditDepts &&
      setEditDepts(currentDepts.map(d => (d.departmentId === deptId ? { ...d, memberIds } : d)));
  };

  return (
    <div className="w-full h-full relative">
      {/* Left Handle for incoming connections */}
      <Handle
        type="target"
        position={Position.Left}
        style={{ background: '#6366f1' }}
        isConnectable={isAdmin}
      />
      
      {isActive ? (
        // Expanded/Editing Node Rendering
        <div className="text-left w-full space-y-3 font-sans" onClick={(e) => e.stopPropagation()}>
          <div className="flex justify-between items-center pb-1.5 border-b border-slate-100 dark:border-slate-800">
            <span className="font-bold text-[11px] text-indigo-600 dark:text-indigo-400">Configure Stage</span>
            {handleDeleteInlineNode && (
              <Button 
                size="small" 
                type="text" 
                danger 
                icon={<DeleteOutlined className="text-[10px]" />} 
                onClick={(e) => {
                  e.stopPropagation();
                  handleDeleteInlineNode(id);
                }}
                className="nodrag"
              />
            )}
          </div>
          
          <div className="space-y-1">
            <label className="text-[9px] text-slate-400 dark:text-slate-400 block font-semibold uppercase tracking-wider">Stage Name</label>
            <Input
              size="small"
              value={editLabel}
              onChange={(e) => setEditLabel && setEditLabel(e.target.value)}
              placeholder="Stage Name"
              className="text-[11px] h-7 nodrag"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[9px] text-slate-400 dark:text-slate-400 block font-semibold uppercase tracking-wider">Approval Logic</label>
            <Select 
              size="small" 
              value={editRule} 
              onChange={setEditRule}
              className="w-full text-[10px] nodrag"
              styles={{ popup: { root: { zIndex: 10000 } } }}
            >
              <Select.Option value="No approval required">No approval required</Select.Option>
              <Select.Option value="Any single approval">Any single approval</Select.Option>
              <Select.Option value="Majority approval">Majority approval</Select.Option>
              <Select.Option value="All must approve">All must approve</Select.Option>
            </Select>
          </div>

          <div className="space-y-1">
            <label className="text-[9px] text-slate-400 dark:text-slate-400 block font-semibold uppercase tracking-wider">Authorized Roles</label>
            <Select 
              size="small" 
              mode="multiple" 
              value={editRoles} 
              onChange={setEditRoles}
              className="w-full text-[10px] nodrag"
              placeholder="Roles"
              maxTagCount={1}
              styles={{ popup: { root: { zIndex: 10000 } } }}
            >
              <Select.Option value="Admin">Admin</Select.Option>
              <Select.Option value="Department Admin">Dept Admin</Select.Option>
              <Select.Option value="Creator">Creator</Select.Option>
              <Select.Option value="Reviewer">Reviewer</Select.Option>
              <Select.Option value="Approver">Approver</Select.Option>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-[9px] text-slate-400 dark:text-slate-400 block font-semibold uppercase tracking-wider">Authorized Departments</label>

            {currentDepts.map((dep) => {
              const dept = departments.find(d => d.id === dep.departmentId);
              const memberOptions = dept
                ? dept.members.map(m => ({ value: m.id, label: `${m.name} · ${m.role}` }))
                : [];
              return (
                <div
                  key={dep.departmentId}
                  className="rounded-md border border-slate-200 dark:border-slate-700 p-1.5 space-y-1 bg-slate-50/60 dark:bg-slate-800/40"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-200">
                      {dept ? `${dept.name} (${dept.code})` : `Dept #${dep.departmentId}`}
                    </span>
                    <Button
                      size="small"
                      type="text"
                      danger
                      icon={<CloseOutlined className="text-[9px]" />}
                      onClick={(e) => { e.stopPropagation(); removeDept(dep.departmentId); }}
                      className="nodrag h-5 w-5 min-w-0 p-0 flex items-center justify-center"
                    />
                  </div>
                  <Select
                    size="small"
                    mode="multiple"
                    value={dep.memberIds}
                    onChange={(vals) => setDeptMembers(dep.departmentId, vals as string[])}
                    className="w-full text-[10px] nodrag"
                    placeholder="All members (whole department)"
                    maxTagCount={2}
                    optionFilterProp="label"
                    showSearch
                    styles={{ popup: { root: { zIndex: 10000 } } }}
                    options={memberOptions}
                  />
                </div>
              );
            })}

            <Select
              size="small"
              value={null}
              onChange={(deptId) => deptId && addDept(deptId as string)}
              className="w-full text-[10px] nodrag"
              placeholder="+ Add department..."
              optionFilterProp="label"
              showSearch
              styles={{ popup: { root: { zIndex: 10000 } } }}
              options={availableDeptOptions}
              notFoundContent="All departments added"
            />
            <div className="text-[8px] text-slate-400 dark:text-slate-400 mt-0.5">Leave members empty to authorize the whole department.</div>
          </div>

          <div className="flex gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 justify-end">
            <Button 
              size="small" 
              icon={<CloseOutlined className="text-[10px]" />} 
              onClick={(e) => {
                e.stopPropagation();
                setActiveStageId && setActiveStageId(null);
              }}
              className="h-6 px-2 text-[10px] nodrag"
            >
              Cancel
            </Button>
            <Button 
              size="small" 
              type="primary" 
              icon={<CheckOutlined className="text-[10px]" />} 
              onClick={(e) => {
                e.stopPropagation();
                handleSaveInlineEdit && handleSaveInlineEdit(id);
              }}
              className="h-6 px-2 bg-indigo-600 border-none text-[10px] nodrag"
            >
              Done
            </Button>
          </div>
        </div>
      ) : (
        // Standard Read-Only Node Rendering
        <div className="text-left w-full select-none font-sans">
          <div className="flex items-center justify-between mb-3 gap-2">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 dark:bg-indigo-400 shrink-0 shadow-sm animate-pulse" />
              <span className="font-bold text-[13px] text-slate-800 dark:text-slate-100 tracking-tight leading-snug">
                {name}
              </span>
            </div>
            {!!agendaCount && agendaCount > 0 && (
              <span
                title={`${agendaCount} agenda item(s) currently in this stage`}
                className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-900/30"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                {agendaCount} here
              </span>
            )}
          </div>
          <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
            <div className="flex flex-col gap-1">
              <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                Authorized Roles
              </span>
              <div className="flex flex-wrap gap-1">
                {assignedRoles && assignedRoles.length > 0 ? (
                  assignedRoles.map((role) => (
                    <span 
                      key={role} 
                      className="px-2 py-0.5 rounded-md text-[9px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-350 border border-slate-200 dark:border-slate-700"
                    >
                      {role}
                    </span>
                  ))
                ) : (
                  <span className="text-[10px] italic text-slate-400 dark:text-slate-500">None</span>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                Authorized Departments
              </span>
              <div className="flex flex-wrap gap-1">
                {assignedDepartments && assignedDepartments.length > 0 ? (
                  assignedDepartments.map((dep) => {
                    const dept = departments.find(d => d.id === dep.departmentId);
                    const deptLabel = dept?.name || dep.departmentName || `Dept #${dep.departmentId}`;
                    const detail = dep.memberIds.length === 0
                      ? 'Whole department'
                      : dep.memberIds
                          .map(id => dept?.members.find(m => m.id === id)?.name || `#${id}`)
                          .join(', ');
                    return (
                      <span
                        key={dep.departmentId}
                        className="px-2 py-0.5 rounded-md text-[9px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-900/30"
                      >
                        {deptLabel}: {detail}
                      </span>
                    );
                  })
                ) : (
                  <span className="text-[10px] italic text-slate-400 dark:text-slate-500">None (Role-Based)</span>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                Approval Logic
              </span>
              <div>
                <span className="px-2 py-0.5 rounded-md text-[9px] font-semibold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-900/30">
                  {approvalRule}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Right Handle for outgoing connections */}
      <Handle
        type="source"
        position={Position.Right}
        style={{ background: '#6366f1' }}
        isConnectable={isAdmin}
      />
    </div>
  );
};

const nodeTypes = {
  stageNode: StageNodeComponent,
};

export const WorkflowsView: React.FC = () => {
  const {
    workflows,
    departments,
    agendaItems,
    selectedWorkflowIdForDesign,
    setSelectedWorkflowIdForDesign,
    refreshData
  } = useApp();
  const { user } = useAuth();
  const isAdmin = user?.is_superuser || user?.role === 'Super Admin' || user?.role === 'Admin' || user?.role === 'Department Admin';
  const { message, modal } = App.useApp();

  const [isCreatingWorkflow, setIsCreatingWorkflow] = useState(false);
  const [editingWorkflow, setEditingWorkflow] = useState<Workflow | null>(null);
  const [saving, setSaving] = useState(false);
  const [activeStageId, setActiveStageId] = useState<string | null>(null);
  const [progressWorkflowId, setProgressWorkflowId] = useState<string | null>(null);
  
  // Local temporary states for inline node editing
  const [editLabel, setEditLabel] = useState('');
  const [editRule, setEditRule] = useState<WorkflowStage['approvalRule']>('Any single approval');
  const [editRoles, setEditRoles] = useState<string[]>([]);
  const [editDepts, setEditDepts] = useState<StageDepartment[]>([]);

  const [newWorkflowForm] = Form.useForm();
  const [editWorkflowForm] = Form.useForm();

  const selectedWf = workflows.find(w => w.id === selectedWorkflowIdForDesign);

  // Live count of agenda items currently sitting in each stage of the open workflow,
  // used to badge the designer nodes.
  const stageCounts = React.useMemo(() => {
    const counts: Record<string, number> = {};
    if (!selectedWf) return counts;
    for (const item of agendaItems) {
      if (item.workflowId !== selectedWf.id) continue;
      if (item.status === 'Published' || item.status === 'Rejected') continue;
      let stageId = item.currentStageId;
      if (!stageId) {
        stageId = selectedWf.stages.find(s => s.name === item.currentStage)?.id;
      }
      if (stageId) counts[stageId] = (counts[stageId] || 0) + 1;
    }
    return counts;
  }, [agendaItems, selectedWf]);

  // React Flow state adapters
  const [nodes, setNodes] = useState<FlowNode[]>([]);
  const [edges, setEdges] = useState<FlowEdge[]>([]);
  const edgeReconnectSuccessful = React.useRef(true);

  // Load initial nodes and edges when workflow is selected
  useEffect(() => {
    if (!selectedWf) return;

    const flowNodes = selectedWf.stages.map((stg, idx) => {
      return {
        id: stg.id,
        type: 'stageNode',
        position: { x: idx * 360 + 50, y: 150 },
        data: {
          name: stg.name,
          approvalRule: stg.approvalRule,
          assignedRoles: stg.assignedRoles,
          assignedDepartments: stg.assignedDepartments || [],
          isAdmin,
        },
        className: 'stage-node',
      };
    });

    const flowEdges = selectedWf.stages.slice(0, -1).map((stg, idx) => {
      const nextStg = selectedWf.stages[idx + 1];
      return {
        id: `e-${stg.id}-${nextStg.id}`,
        source: stg.id,
        target: nextStg.id,
        type: 'straight',
        animated: true,
        style: { stroke: '#6366f1', strokeWidth: 3 },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: '#6366f1',
        },
      };
    });

    setNodes(flowNodes);
    setEdges(flowEdges);
    setActiveStageId(null);
  }, [selectedWorkflowIdForDesign]);

  // Handle saving the inline node edit back to the flow nodes state
  const handleSaveInlineEdit = useCallback((id: string) => {
    setNodes((nds) =>
      nds.map((node) => {
        if (node.id === id) {
          return {
            ...node,
            data: {
              ...node.data,
              name: editLabel,
              approvalRule: editRule,
              assignedRoles: editRoles,
              assignedDepartments: editDepts
            }
          };
        }
        return node;
      })
    );
    setActiveStageId(null);
  }, [editLabel, editRule, editRoles, editDepts]);

  // Delete node directly from active editing
  const handleDeleteInlineNode = useCallback((id: string) => {
    setNodes((nds) => nds.filter((n) => n.id !== id));
    setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    setActiveStageId(null);
  }, []);

  // Sync state changes down to custom node data (for active stage configuring)
  useEffect(() => {
    if (!selectedWf) return;

    setNodes((nds) => 
      nds.map((node) => {
        const isActive = activeStageId === node.id;
        return {
          ...node,
          data: {
            ...node.data,
            isActive,
            isAdmin,
            agendaCount: stageCounts[node.id] || 0,
            editLabel: isActive ? editLabel : undefined,
            editRule: isActive ? editRule : undefined,
            editRoles: isActive ? editRoles : undefined,
            editDepts: isActive ? editDepts : undefined,
            setEditLabel,
            setEditRule,
            setEditRoles,
            setEditDepts,
            handleSaveInlineEdit,
            handleDeleteInlineNode,
            setActiveStageId,
          },
          className: `stage-node ${isActive ? 'stage-node-active' : ''}`,
          style: { zIndex: isActive ? 1000 : 1 }
        };
      })
    );
  }, [activeStageId, editLabel, editRule, editRoles, editDepts, isAdmin, stageCounts, handleSaveInlineEdit, handleDeleteInlineNode]);

  // Node and edge change handlers
  const onNodesChange = useCallback((changes: any) => {
    setNodes((nds) => applyNodeChanges(changes, nds));
  }, []);

  const onEdgesChange = useCallback((changes: any) => {
    setEdges((eds) => applyEdgeChanges(changes, eds));
  }, []);

  // Connection handler
  const onConnect = useCallback((params: Connection) => {
    const newEdge = {
      ...params,
      id: `e-${params.source}-${params.target}`,
      type: 'straight',
      animated: true,
      style: { stroke: '#6366f1', strokeWidth: 3 },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: '#6366f1',
      },
    };
    setEdges((eds) => addEdge(newEdge as any, eds as any) as any);
  }, []);

  // Reconnect handlers for drag-to-reconnect and drag-to-delete in empty space
  const onReconnectStart = useCallback(() => {
    edgeReconnectSuccessful.current = false;
  }, []);

  const onReconnect = useCallback((oldEdge: FlowEdge, newConnection: Connection) => {
    edgeReconnectSuccessful.current = true;
    setEdges((eds) => {
      const filtered = eds.filter((e) => e.id !== oldEdge.id);
      const newEdge = {
        ...oldEdge,
        id: `e-${newConnection.source}-${newConnection.target}`,
        source: newConnection.source,
        target: newConnection.target,
        sourceHandle: newConnection.sourceHandle,
        targetHandle: newConnection.targetHandle,
        type: 'straight',
        animated: true,
        style: { stroke: '#6366f1', strokeWidth: 3 },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: '#6366f1',
        },
      };
      return addEdge(newEdge as any, filtered as any) as any;
    });
    message.success('Connection updated');
  }, [message]);

  const onReconnectEnd = useCallback((_: any, edge: FlowEdge) => {
    if (!edgeReconnectSuccessful.current) {
      setEdges((eds) => eds.filter((e) => e.id !== edge.id));
      message.success('Connection removed');
    }
    edgeReconnectSuccessful.current = true;
  }, [message]);

  // Click handler to delete connections with a confirm dialog
  const onEdgeClick = useCallback((event: React.MouseEvent, edge: FlowEdge) => {
    event.stopPropagation();
    Modal.confirm({
      title: 'Remove Connection',
      content: 'Are you sure you want to delete this connection between stages?',
      okText: 'Yes, Delete',
      okType: 'danger',
      cancelText: 'Cancel',
      onOk() {
        setEdges((eds) => eds.filter((e) => e.id !== edge.id));
        message.success('Connection removed');
      },
    });
  }, [message]);

  // Persist the designed stages to the backend (left-to-right by node position).
  const handleSaveDesign = async () => {
    if (!selectedWf) return;
    setSaving(true);
    try {
      const ordered = [...nodes].sort((a, b) => a.position.x - b.position.x);
      const stages: WorkflowStageInput[] = ordered.map((node, idx) => ({
        name: (node.data.name as string) || 'Review Stage',
        order: idx,
        assigned_roles: (node.data.assignedRoles as string[]) || [],
        approval_rule: (node.data.approvalRule as string) || 'No approval required',
        assigned_departments: ((node.data.assignedDepartments as StageDepartment[]) || []).map(d => ({
          department_id: Number(d.departmentId),
          member_ids: (d.memberIds || []).map(id => Number(id)),
        })),
      }));
      await workflowsApi.update(Number(selectedWf.id), { stages });
      message.success('Pipeline layout saved');
      await refreshData();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to save pipeline');
    } finally {
      setSaving(false);
    }
  };

  // Add a new node to the canvas
  const handleAddNode = () => {
    const newId = `s-${Date.now()}`;
    // Place new nodes in a compact wrapping grid so they stay on-screen (instead
    // of marching off to the right) and are easy to find/edit immediately.
    const col = nodes.length % 4;
    const row = Math.floor(nodes.length / 4);
    const newNode: FlowNode = {
      id: newId,
      type: 'stageNode',
      position: { x: col * 320 + 40, y: row * 280 + 40 },
      data: {
        name: 'New Review Stage',
        approvalRule: 'Any single approval',
        assignedRoles: ['Reviewer'],
        assignedDepartments: [],
        isAdmin,
      },
      className: 'stage-node',
    };

    setNodes((nds) => [...nds, newNode]);

    // Auto-open inline editor for the new node
    setEditLabel('New Review Stage');
    setEditRule('Any single approval');
    setEditRoles(['Reviewer']);
    setEditDepts([]);
    setActiveStageId(newId);
  };

  // Create new workflow record via the API.
  const handleCreateWorkflow = async (values: { name: string; departmentIds?: (string | number)[]; meetingType?: string }) => {
    setSaving(true);
    try {
      const defaultStages: WorkflowStageInput[] = [
        { name: 'Draft', order: 0, assigned_roles: ['Creator'], approval_rule: 'No approval required', assigned_departments: [] },
        { name: 'Department Review', order: 1, assigned_roles: ['Department Admin'], approval_rule: 'Any single approval', assigned_departments: [] },
        { name: 'Legal Review', order: 2, assigned_roles: ['Reviewer'], approval_rule: 'All must approve', assigned_departments: [] },
        { name: 'Final Approval', order: 3, assigned_roles: ['Approver'], approval_rule: 'Majority approval', assigned_departments: [] },
        { name: 'Published', order: 4, assigned_roles: ['Department Admin'], approval_rule: 'No approval required', assigned_departments: [] },
      ];
      const deptIds = (values.departmentIds || []).map(Number).filter(n => !Number.isNaN(n));
      const created = await workflowsApi.create({
        name: values.name,
        department_id: deptIds.length ? deptIds[0] : null,
        department_ids: deptIds,
        meeting_type: values.meetingType || null,
        stages: defaultStages,
      });
      message.success('Workflow created');
      setIsCreatingWorkflow(false);
      newWorkflowForm.resetFields();
      await refreshData();
      setSelectedWorkflowIdForDesign(String(created.id));
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to create workflow');
    } finally {
      setSaving(false);
    }
  };

  // Open the edit modal. Fields are filled by the effect below — once the modal
  // (and its Form) has mounted — so we never call setFieldsValue on an unmounted
  // form (which warns "useForm not connected").
  const openEditWorkflow = (wf: Workflow) => {
    setEditingWorkflow(wf);
  };

  // Populate the edit form after the modal mounts.
  useEffect(() => {
    if (!editingWorkflow) return;
    const deptIds = (editingWorkflow.departmentIds && editingWorkflow.departmentIds.length)
      ? editingWorkflow.departmentIds
      : (editingWorkflow.departmentId ? [editingWorkflow.departmentId] : []);
    editWorkflowForm.setFieldsValue({
      name: editingWorkflow.name,
      meetingType: editingWorkflow.meetingType,
      // Keep as strings so they match the Select option values (Department.id: string).
      departmentIds: deptIds.map(String),
    });
  }, [editingWorkflow, editWorkflowForm]);

  // Persist name / meeting body / department scope for an existing workflow.
  const handleEditWorkflow = async (values: { name: string; departmentIds?: (string | number)[]; meetingType?: string }) => {
    if (!editingWorkflow) return;
    setSaving(true);
    try {
      const deptIds = (values.departmentIds || []).map(Number).filter(n => !Number.isNaN(n));
      await workflowsApi.update(Number(editingWorkflow.id), {
        name: values.name,
        department_id: deptIds.length ? deptIds[0] : null,
        department_ids: deptIds,
        meeting_type: values.meetingType || null,
      });
      message.success('Workflow updated');
      setEditingWorkflow(null);
      editWorkflowForm.resetFields();
      await refreshData();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to update workflow');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteWorkflow = async (wf: Workflow) => {
    try {
      await workflowsApi.remove(Number(wf.id));
      message.success('Workflow deleted');
      await refreshData();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to delete workflow');
    }
  };

  // Each workflow renders as a structured block: icon chip + identity line on
  // top, then a fixed label gutter (Scope / Stages) so values start at the same
  // x-position in every row. Stages read as a numbered pipeline stepper.
  const listColumns = [
    {
      title: 'Workflow',
      key: 'workflow',
      render: (_: unknown, record: Workflow) => {
        const names = (record.departmentNames && record.departmentNames.length)
          ? record.departmentNames
          : (record.departmentName ? [record.departmentName] : []);
        const isPlanning = record.meetingType === 'Planning Commission';
        return (
          <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-500 dark:text-indigo-400 flex items-center justify-center text-base shrink-0">
              <BranchesOutlined />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              {/* Identity line */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-[13.5px] text-slate-800 dark:text-slate-100 break-words leading-snug">{record.name}</span>
                {record.meetingType && (
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                    isPlanning
                      ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300'
                      : 'bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${isPlanning ? 'bg-sky-500' : 'bg-orange-500'}`} />
                    {record.meetingType}
                  </span>
                )}
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  {record.stages.length} stage{record.stages.length === 1 ? '' : 's'}
                </span>
              </div>
              {/* Fixed label gutter keeps Scope/Stages values column-aligned across rows */}
              <div className="grid grid-cols-[56px_minmax(0,1fr)] gap-x-2 gap-y-1.5 items-start">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 pt-[3px]">Scope</span>
                <div className="flex flex-wrap gap-1 min-w-0">
                  {names.length ? (
                    names.map((n) => (
                      <span key={n} className="inline-flex items-center rounded-full bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 text-[11px] font-medium px-2 py-0.5">
                        {n}
                      </span>
                    ))
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300 text-[11px] font-medium px-2 py-0.5">
                      Org-wide · all departments
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 pt-[3px]">Stages</span>
                <div className="flex flex-wrap items-center gap-y-1.5 gap-x-1 min-w-0">
                  {record.stages.map((s, idx) => (
                    <React.Fragment key={s.id}>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 pl-1 pr-2 py-0.5">
                        <span className="w-4 h-4 rounded-full bg-indigo-100 dark:bg-indigo-500/25 text-indigo-600 dark:text-indigo-300 text-[9px] font-bold flex items-center justify-center leading-none">
                          {idx + 1}
                        </span>
                        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">{s.name}</span>
                      </span>
                      {idx < record.stages.length - 1 && (
                        <ArrowRightOutlined className="text-slate-300 dark:text-slate-600 text-[9px] shrink-0" />
                      )}
                    </React.Fragment>
                  ))}
                </div>
              </div>
            </div>
          </div>
            <div className="flex flex-wrap lg:justify-end items-center gap-2 shrink-0 pl-12 lg:pl-0">
              {isAdmin && (
                <Button size="small" type="primary" ghost icon={<SettingOutlined />} onClick={() => setSelectedWorkflowIdForDesign(record.id)}>
                  Designer
                </Button>
              )}
              <Button size="small" icon={<NodeIndexOutlined />} onClick={() => setProgressWorkflowId(record.id)}>
                Track Progress
              </Button>
              {isAdmin && (
                <Dropdown
                  trigger={['click']}
                  menu={{
                    items: [
                      { key: 'edit', icon: <EditOutlined />, label: 'Edit workflow' },
                      { type: 'divider' as const },
                      { key: 'delete', icon: <DeleteOutlined />, label: 'Delete', danger: true },
                    ],
                    onClick: ({ key }) => {
                      if (key === 'edit') openEditWorkflow(record);
                      if (key === 'delete') {
                        modal.confirm({
                          title: 'Delete this workflow?',
                          content: `"${record.name}" and its pipeline stages will be removed. This cannot be undone.`,
                          okText: 'Delete',
                          okButtonProps: { danger: true },
                          onOk: () => handleDeleteWorkflow(record),
                        });
                      }
                    },
                  }}
                >
                  <Button size="small" icon={<MoreOutlined />} />
                </Dropdown>
              )}
            </div>
          </div>
        );
      }
    }
  ];

  if (progressWorkflowId) {
    return (
      <WorkflowProgressView
        workflowId={progressWorkflowId}
        onBack={() => setProgressWorkflowId(null)}
      />
    );
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      {selectedWf && isAdmin ? (
        <>
          <div className="flex items-center justify-between flex-wrap gap-3">
            <Button icon={<ArrowLeftOutlined />} onClick={() => {
              setSelectedWorkflowIdForDesign(null);
              setActiveStageId(null);
            }}>
              Back to Workflow List
            </Button>
            
            {isAdmin && (
              <Space>
                <Button 
                  type="dashed" 
                  icon={<PlusOutlined />} 
                  onClick={handleAddNode}
                  className="border-indigo-500 text-indigo-500 hover:text-indigo-400 hover:border-indigo-400"
                >
                  Add Stage Node
                </Button>
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={saving}
                  onClick={handleSaveDesign}
                  className="bg-indigo-600 hover:bg-indigo-500 border-none"
                >
                  Save Pipeline Layout
                </Button>
              </Space>
            )}
          </div>

          <Row gutter={[16, 16]}>
            <Col span={24}>
              <Card 
                title={`Interactive Node Editor: ${selectedWf.name}`} 
                variant="borderless" 
                className="shadow-sm overflow-hidden"
                styles={{ body: { padding: 0 } }}
              >
                <div className="h-[calc(100vh-260px)] min-h-[560px] w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 relative">
                  <ReactFlow
                    nodes={nodes}
                    edges={edges}
                    nodeTypes={nodeTypes}
                    defaultEdgeOptions={{ type: 'straight' } as any}
                    connectionLineType={'straight' as any}
                    onNodesChange={isAdmin ? onNodesChange : undefined}
                    onEdgesChange={isAdmin ? onEdgesChange : undefined}
                    onConnect={isAdmin ? onConnect : undefined}
                    onReconnect={isAdmin ? onReconnect : undefined}
                    onReconnectStart={isAdmin ? onReconnectStart : undefined}
                    onReconnectEnd={isAdmin ? onReconnectEnd : undefined}
                    onEdgeClick={isAdmin ? onEdgeClick : undefined}
                    nodesDraggable={isAdmin}
                    nodesConnectable={isAdmin}
                    elementsSelectable={isAdmin}
                    onNodeClick={isAdmin ? (_, node) => {
                      // Skip if already active to avoid resets
                      if (activeStageId === node.id) return;

                      setActiveStageId(node.id);

                      // Pull the CURRENT node configuration into the inline editors.
                      // Read every field (name included) from the live node data, not
                      // from selectedWf.stages — the node data holds in-progress edits
                      // that haven't been persisted/refreshed yet, so reading the name
                      // from the DB copy would revert it to the stale/default value.
                      setEditLabel(node.data.name as string);
                      setEditRule(node.data.approvalRule as WorkflowStage['approvalRule']);
                      setEditRoles(node.data.assignedRoles as string[]);
                      setEditDepts((node.data.assignedDepartments as StageDepartment[]) || []);
                    } : undefined}
                    fitView
                    fitViewOptions={{ padding: 0.25 }}
                    minZoom={0.2}
                    maxZoom={2.5}
                    zoomOnScroll
                    zoomOnPinch
                    zoomOnDoubleClick
                    panOnDrag
                    proOptions={{ hideAttribution: true }}
                  >
                    <Background color="var(--grid-color, #cbd5e1)" gap={22} size={1.5} />
                    <Controls showInteractive={false} />
                    <MiniMap pannable zoomable nodeColor="#6366f1" maskColor="rgba(0,0,0,0.06)" className="!bg-white dark:!bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700" />
                  </ReactFlow>
                </div>
              </Card>
            </Col>
          </Row>
        </>
      ) : (
        <div className="space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h2 className="text-xl font-bold m-0 text-slate-800 dark:text-slate-100">Workflow Approval Pipelines</h2>
              <p className="text-slate-500 dark:text-slate-400 text-sm m-0">Design, structure, and chain agenda approval procedures across legal, financial, and executive reviews using React Flow nodes.</p>
            </div>
            {isAdmin && (
              <Button 
                type="primary" 
                icon={<PlusOutlined />} 
                onClick={() => setIsCreatingWorkflow(true)}
                className="bg-indigo-600 hover:bg-indigo-500 border-none"
              >
                Create Workflow
              </Button>
            )}
          </div>

          <Card variant="borderless" className="shadow-sm">
            <Table
              columns={listColumns}
              dataSource={workflows}
              rowKey="id"
              showHeader={false}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              className="workflow-list-table"
            />
            <style>{`
              /* Stacked rows read top-down; content cell anchors to the top,
                 actions stay vertically centered against the whole block. */
              .workflow-list-table .ant-table-tbody > tr > td { vertical-align: top; padding-top: 16px; padding-bottom: 16px; }
              .workflow-list-table .ant-table-tbody > tr > td:last-child { vertical-align: middle; }
              .workflow-list-table .ant-table-tbody > tr:hover > td { background: rgba(99, 102, 241, 0.04); }
              .dark .workflow-list-table .ant-table-tbody > tr:hover > td { background: rgba(129, 140, 248, 0.07); }
            `}</style>
          </Card>
        </div>
      )}

      {/* Create Workflow Modal */}
      <Modal
        title="Create Approval Workflow"
        open={isCreatingWorkflow}
        onCancel={() => setIsCreatingWorkflow(false)}
        onOk={() => newWorkflowForm.submit()}
        confirmLoading={saving}
        destroyOnHidden
      >
        <Form form={newWorkflowForm} layout="vertical" onFinish={handleCreateWorkflow}>
          <Form.Item name="name" label="Workflow Name" rules={[{ required: true, message: 'Please enter workflow name' }]}>
            <Input placeholder="e.g. Environmental Planning Review" />
          </Form.Item>
          <Form.Item
            name="meetingType"
            label="Meeting Body"
            tooltip="Which meeting this workflow serves. Lets City Council and Planning Commission have separate approval workflows."
          >
            <Select placeholder="Optional — e.g. City Council or Planning Commission" allowClear
              options={[
                { value: 'City Council', label: 'City Council' },
                { value: 'Planning Commission', label: 'Planning Commission' },
              ]}
            />
          </Form.Item>
          <Form.Item
            name="departmentIds"
            label="Departments (optional)"
            tooltip="Select one or more departments this workflow serves. Stages can still involve members and roles from any department. Leave blank for an org-wide (cross-department) workflow."
          >
            <Select
              mode="multiple"
              allowClear
              placeholder="Select departments — leave blank for org-wide"
              optionFilterProp="label"
              options={departments.map(d => ({ value: d.id, label: d.name }))}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Edit Workflow"
        open={!!editingWorkflow}
        onCancel={() => setEditingWorkflow(null)}
        onOk={() => editWorkflowForm.submit()}
        confirmLoading={saving}
        destroyOnHidden
      >
        <Form form={editWorkflowForm} layout="vertical" onFinish={handleEditWorkflow}>
          <Form.Item name="name" label="Workflow Name" rules={[{ required: true, message: 'Please enter workflow name' }]}>
            <Input placeholder="e.g. Environmental Planning Review" />
          </Form.Item>
          <Form.Item
            name="meetingType"
            label="Meeting Body"
            tooltip="Which meeting this workflow serves. Lets City Council and Planning Commission have separate approval workflows."
          >
            <Select placeholder="Optional — e.g. City Council or Planning Commission" allowClear
              options={[
                { value: 'City Council', label: 'City Council' },
                { value: 'Planning Commission', label: 'Planning Commission' },
              ]}
            />
          </Form.Item>
          <Form.Item
            name="departmentIds"
            label="Departments (optional)"
            tooltip="Select one or more departments this workflow serves. Stages can still involve members and roles from any department. Leave blank for an org-wide (cross-department) workflow."
          >
            <Select
              mode="multiple"
              allowClear
              placeholder="Select departments — leave blank for org-wide"
              optionFilterProp="label"
              options={departments.map(d => ({ value: d.id, label: d.name }))}
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};
