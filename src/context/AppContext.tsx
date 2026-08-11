"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  Department,
  Template,
  Workflow,
  AgendaItem,
} from '../data/mockData';
import { useAuth } from './AuthContext';
import { useTheme } from './ThemeContext';
import { agendaApi, departmentsApi, templatesApi, workflowsApi } from '../lib/services';
import {
  agendaDetailAdapter,
  agendaSummaryAdapter,
  departmentAdapter,
  newestWorkflowFirst,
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
  /** Re-exported from `ThemeContext`, which owns the preference and outlives
   *  this provider — the sign-in screens need it before the app mounts. */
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
  /** Whether there is a level to go back to: an open drill-down, or a module
   *  visited before this one. */
  canGoBack: boolean;
  /** Up one level — closes a drill-down, otherwise returns to the previous module. */
  goBack: () => void;
  loadingData: boolean;
  refreshData: () => Promise<void>;
  loadAgendaDetail: (id: string) => Promise<AgendaItem | null>;
  upsertAgendaItem: (item: AgendaItem) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const { theme, setTheme } = useTheme();
  const [activeModule, setActiveModuleState] = useState<ModuleType>('dashboard');
  const [departments, setDepartments] = useState<Department[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [agendaItems, setAgendaItems] = useState<AgendaItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [selectedAgendaIdForReview, setSelectedAgendaIdForReview] = useState<string | null>(null);
  const [selectedDeptIdForDetail, setSelectedDeptIdForDetail] = useState<string | null>(null);
  const [selectedWorkflowIdForDesign, setSelectedWorkflowIdForDesign] = useState<string | null>(null);

  // Where the reader has been, so Back has a real destination instead of always
  // dropping them on the dashboard.
  const [moduleTrail, setModuleTrail] = useState<ModuleType[]>([]);

  // Navigate to a module and record it in the URL so refresh keeps the page and
  // the browser Back/Forward buttons move between modules.
  const setActiveModule = useCallback((m: ModuleType) => {
    // The module being left is read from the hash rather than from state: this
    // callback is created once, and the hash is the same source the router below
    // syncs from, so it cannot go stale.
    const leaving = readModuleFromHash();
    if (leaving !== m) setModuleTrail(trail => [...trail, leaving]);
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
      const next = readModuleFromHash();
      setActiveModuleState(next);
      // The browser's own Back walks the same trail, so consume the step it just
      // took. Without this the in-app Back would offer to return to a module the
      // reader has already stepped out of, and the two controls would disagree.
      setModuleTrail(trail => (trail[trail.length - 1] === next ? trail.slice(0, -1) : trail));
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

  const hasDrillDown =
    !!selectedAgendaIdForReview || !!selectedDeptIdForDetail || !!selectedWorkflowIdForDesign;

  /**
   * Up one level.
   *
   * A drill-down is the nearest level: an open agenda, department or workflow is
   * standing on top of its own module's list, and closing it is what "back" means
   * from a detail screen. Only once nothing is open does Back leave the module,
   * and then it returns to the one actually visited before — not to the dashboard,
   * which would strand anyone who arrived from somewhere else.
   */
  const goBack = useCallback(() => {
    if (hasDrillDown) {
      setSelectedAgendaIdForReview(null);
      setSelectedDeptIdForDetail(null);
      setSelectedWorkflowIdForDesign(null);
      return;
    }
    const previous = moduleTrail[moduleTrail.length - 1];
    if (!previous) return;
    setModuleTrail(trail => trail.slice(0, -1));
    // Deliberately not `setActiveModule`: that would record this hop too, and Back
    // would bounce between the same two screens forever.
    setActiveModuleState(previous);
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', `#${previous}`);
    }
  }, [hasDrillDown, moduleTrail]);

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
      // Sorted here rather than in the list screen so every surface that reads
      // workflows — the library, the dashboard's pipeline tracks, the submit
      // dialog's picker — agrees on the order.
      setWorkflows(wfs.map(workflowAdapter).sort(newestWorkflowFirst));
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
      canGoBack: hasDrillDown || moduleTrail.length > 0,
      goBack,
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
