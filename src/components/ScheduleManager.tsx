"use client";

import React, { useCallback, useEffect, useState } from 'react';
import { Card, DatePicker, Select, Input, Button, Tag, Popconfirm, List, App } from 'antd';
import { ClockCircleOutlined } from '@ant-design/icons';
import type { Dayjs } from 'dayjs';
import {
  scheduleApi,
  ApiSchedule,
  ScheduleTargetType,
  ScheduleActionType,
  ScheduleStatusType,
} from '../lib/services';
import { ApiError } from '../lib/api';

interface Props {
  targetType: ScheduleTargetType;
  targetId: number;
  actions?: ScheduleActionType[];
}

const statusColor = (s: ScheduleStatusType): string => {
  if (s === 'Done') return 'success';
  if (s === 'Failed') return 'error';
  if (s === 'Cancelled') return 'default';
  return 'processing';
};

export const ScheduleManager: React.FC<Props> = ({
  targetType,
  targetId,
  actions = ['Advance Stage', 'Publish', 'Reminder'],
}) => {
  const { message } = App.useApp();
  const [items, setItems] = useState<ApiSchedule[]>([]);
  const [action, setAction] = useState<ScheduleActionType>(actions[0]);
  const [when, setWhen] = useState<Dayjs | null>(null);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await scheduleApi.list({ target_type: targetType, target_id: targetId });
      setItems(res.items);
    } catch {
      /* non-fatal: leave list empty */
    }
  }, [targetType, targetId]);

  useEffect(() => {
    load();
  }, [load]);

  const create = async () => {
    if (!when) {
      message.warning('Pick a date & time');
      return;
    }
    if (action === 'Reminder' && !note.trim()) {
      message.warning('A reminder needs a message');
      return;
    }
    setLoading(true);
    try {
      await scheduleApi.create({
        target_type: targetType,
        target_id: targetId,
        action,
        scheduled_for: when.toISOString(),
        note: note || undefined,
      });
      message.success('Action scheduled');
      setNote('');
      setWhen(null);
      await load();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to schedule');
    } finally {
      setLoading(false);
    }
  };

  const cancel = async (id: number) => {
    try {
      await scheduleApi.cancel(id);
      message.success('Cancelled');
      await load();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to cancel');
    }
  };

  return (
    <Card
      title={<span><ClockCircleOutlined /> Scheduler</span>}
      variant="borderless"
      className="shadow-sm"
    >
      <div className="space-y-2">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Run an action automatically at a future time.
        </p>
        <Select<ScheduleActionType>
          className="w-full"
          value={action}
          onChange={setAction}
          options={actions.map((a) => ({ value: a, label: a }))}
        />
        <DatePicker
          className="w-full"
          showTime
          value={when}
          onChange={(v) => setWhen(v)}
          placeholder="When to run"
        />
        {action === 'Reminder' && (
          <Input.TextArea
            rows={2}
            placeholder="Reminder message"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        )}
        <Button type="primary" block loading={loading} onClick={create}>
          Schedule
        </Button>
      </div>

      {items.length > 0 && (
        <List
          className="mt-3"
          size="small"
          dataSource={items}
          renderItem={(it) => (
            <List.Item
              actions={
                it.status === 'Pending'
                  ? [
                      <Popconfirm
                        key="cancel"
                        title="Cancel this scheduled action?"
                        okText="Cancel it"
                        onConfirm={() => cancel(it.id)}
                      >
                        <Button type="link" size="small" danger className="px-0 text-xs">Cancel</Button>
                      </Popconfirm>,
                    ]
                  : []
              }
            >
              <div className="text-xs">
                <div className="font-semibold text-slate-700 dark:text-slate-300">
                  {it.action} <Tag color={statusColor(it.status)} className="m-0">{it.status}</Tag>
                </div>
                <div className="text-[11px] text-slate-400 dark:text-slate-400">
                  {new Date(it.scheduled_for).toLocaleString()}
                </div>
                {it.note && <div className="text-[11px] italic text-slate-500 dark:text-slate-400">&quot;{it.note}&quot;</div>}
                {it.error && <div className="text-[11px] text-rose-500">{it.error}</div>}
              </div>
            </List.Item>
          )}
        />
      )}
    </Card>
  );
};
