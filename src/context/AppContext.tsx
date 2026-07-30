"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  Department,
  Template,
  Workflow,
  AgendaItem,
} from '../data/mockData';
import { useAuth } from './AuthContext';
import { agendaApi, departmentsApi, templatesApi, workflowsApi } from '../lib/services';
import {
  agendaDetailAdapter,
  agendaSummaryAdapter,
  departmentAdapter,
  templateAdapter,
  workflowAdapter,
} from '../lib/adapters';

export type ModuleType =
  | 'dashboard'
  | 'departments'
  | 'members'
  | 'templates'
  | 'workflows'
  | 'agenda'
  | 'meetings'
  | 'merge'
  | 'reports'
  | 'settings';

const MODULES: ModuleType[] = [
  'dashboard', 'departments', 'members', 'templates', 'workflows',
  'agenda', 'meetings', 'merge', 'reports', 'settings',
];

// Read the active module from the URL hash (falls back to the dashboard).
const readModuleFromHash = (): ModuleType => {
  if (typeof window === 'undefined') return 'dashboard';
  const h = window.location.hash.replace(/^#/, '') as ModuleType;
  return MODULES.includes(h) ? h : 'dashboard';
};

interface AppContextType {
  theme: 'light' | 'dark';
  setTheme: (theme: 'light' | 'dark') => void;
  activeModule: ModuleType;
  setActiveModule: (module: ModuleType) => void;
  departments: Department[];
  setDepartments: React.Dispatch<React.SetStateAction<Department[]>>;
  templates: Template[];
  setTemplates: React.Dispatch<React.SetStateAction<Template[]>>;
  workflows: Workflow[];
  setWorkflows: React.Dispatch<React.SetStateAction<Workflow[]>>;
  agendaItems: AgendaItem[];
  setAgendaItems: React.Dispatch<React.SetStateAction<AgendaItem[]>>;
  selectedAgendaIdForReview: string | null;
  setSelectedAgendaIdForReview: (id: string | null) => void;
  selectedDeptIdForDetail: string | null;
  setSelectedDeptIdForDetail: (id: string | null) => void;
  selectedWorkflowIdForDesign: string | null;
  setSelectedWorkflowIdForDesign: (id: string | null) => void;
  loadingData: boolean;
  refreshData: () => Promise<void>;
  loadAgendaDetail: (id: string) => Promise<AgendaItem | null>;
  upsertAgendaItem: (item: AgendaItem) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const [theme, setThemeState] = useState<'light' | 'dark'>('light');
  const [activeModule, setActiveModuleState] = useState<ModuleType>('dashboard');
  const [departments, setDepartments] = useState<Department[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [agendaItems, setAgendaItems] = useState<AgendaItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [selectedAgendaIdForReview, setSelectedAgendaIdForReview] = useState<string | null>(null);
  const [selectedDeptIdForDetail, setSelectedDeptIdForDetail] = useState<string | null>(null);
  const [selectedWorkflowIdForDesign, setSelectedWorkflowIdForDesign] = useState<string | null>(null);

  // Navigate to a module and record it in the URL so refresh keeps the page and
  // the browser Back/Forward buttons move between modules.
  const setActiveModule = useCallback((m: ModuleType) => {
    setActiveModuleState(m);
    if (typeof window !== 'undefined' && window.location.hash.replace(/^#/, '') !== m) {
      window.history.pushState(null, '', `#${m}`);
    }
  }, []);

  // On load, restore the module from the URL; on Back/Forward, follow the URL.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.hash.replace(/^#/, '')) {
      setActiveModuleState(readModuleFromHash());
    } else {
      window.history.replaceState(null, '', `#${readModuleFromHash()}`);
    }
    const sync = () => {
      setActiveModuleState(readModuleFromHash());
      // Reset drill-downs so the module's base view shows after Back/Forward.
      setSelectedAgendaIdForReview(null);
      setSelectedDeptIdForDetail(null);
      setSelectedWorkflowIdForDesign(null);
    };
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);

  const setTheme = (newTheme: 'light' | 'dark') => {
    setThemeState(newTheme);
    if (typeof window !== 'undefined') {
      const root = window.document.documentElement;
      root.classList.toggle('dark', newTheme === 'dark');
    }
  };

  useEffect(() => {
    // Default to the clean light theme; ensure the dark class is off.
    setTheme('light');
  }, []);

  const refreshData = useCallback(async () => {
    setLoadingData(true);
    try {
      const [depts, tpls, wfs, agenda] = await Promise.all([
        departmentsApi.list(),
        templatesApi.list(),
        workflowsApi.list(),
        agendaApi.list(),
      ]);
      setDepartments(depts.map(departmentAdapter));
      setTemplates(tpls.items.map(templateAdapter));
      setWorkflows(wfs.map(workflowAdapter));
      setAgendaItems((prev) => {
        const summaries = agenda.items.map(agendaSummaryAdapter);
        return summaries.map((sum) => {
          const existing = prev.find((p) => p.id === sum.id);
          if (existing && existing.content) {
            return {
              ...sum,
              content: existing.content,
              comments: existing.comments,
              attachments: existing.attachments,
              history: existing.history,
              reviews: existing.reviews,
              workflowId: existing.workflowId,
              currentStageId: existing.currentStageId,
            };
          }
          return sum;
        });
      });
    } catch (err) {
      console.error('Failed to load data', err);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      refreshData();
    } else {
      setDepartments([]);
      setTemplates([]);
      setWorkflows([]);
      setAgendaItems([]);
    }
  }, [isAuthenticated, refreshData]);

  const upsertAgendaItem = useCallback((item: AgendaItem) => {
    setAgendaItems((prev) => {
      const idx = prev.findIndex((p) => p.id === item.id);
      if (idx === -1) return [item, ...prev];
      const next = [...prev];
      next[idx] = item;
      return next;
    });
  }, []);

  const loadAgendaDetail = useCallback(
    async (id: string): Promise<AgendaItem | null> => {
      try {
        const detail = await agendaApi.get(Number(id));
        const mapped = agendaDetailAdapter(detail);
        upsertAgendaItem(mapped);
        return mapped;
      } catch (err) {
        console.error('Failed to load agenda detail', err);
        return null;
      }
    },
    [upsertAgendaItem]
  );

  return (
    <AppContext.Provider value={{
      theme,
      setTheme,
      activeModule,
      setActiveModule,
      departments,
      setDepartments,
      templates,
      setTemplates,
      workflows,
      setWorkflows,
      agendaItems,
      setAgendaItems,
      selectedAgendaIdForReview,
      setSelectedAgendaIdForReview,
      selectedDeptIdForDetail,
      setSelectedDeptIdForDetail,
      selectedWorkflowIdForDesign,
      setSelectedWorkflowIdForDesign,
      loadingData,
      refreshData,
      loadAgendaDetail,
      upsertAgendaItem,
    }}>
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
