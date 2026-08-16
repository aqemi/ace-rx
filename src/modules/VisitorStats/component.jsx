import React, { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import IconButton from '@mui/material/IconButton';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import TextField from '@mui/material/TextField';
import Table from '@mui/material/Table';
import TableHead from '@mui/material/TableHead';
import TableBody from '@mui/material/TableBody';
import TableRow from '@mui/material/TableRow';
import TableCell from '@mui/material/TableCell';
import Tooltip from '@mui/material/Tooltip';
import Skeleton from '@mui/material/Skeleton';
import CloseIcon from '@mui/icons-material/Close';
import RefreshIcon from '@mui/icons-material/Refresh';
import * as api from './api';

const RANGES = [
  { value: 7, label: '7 дней' },
  { value: 30, label: '30 дней' },
  { value: 90, label: '90 дней' },
  { value: 0, label: 'Всё время' }
];
const SKELETON_ROWS = 5;

function formatNumber(value) {
  return Number(value || 0).toLocaleString('ru-RU');
}

function SummaryTile({ label, value, loading }) {
  return (
    <div className='visitor-stats__tile'>
      <div className='visitor-stats__tile-label'>{label}</div>
      <div className='visitor-stats__tile-value'>
        {loading ? <Skeleton animation='wave' variant='text' width={80} /> : formatNumber(value)}
      </div>
    </div>
  );
}

function DailyChart({ daily }) {
  if (!daily.length) {
    return <div className='visitor-stats__empty'>Нет данных за период</div>;
  }

  const max = daily.reduce((acc, item) => Math.max(acc, item.visits), 0) || 1;

  return (
    <div className='visitor-stats__chart'>
      {daily.map((item) => (
        <Tooltip
          key={item.day}
          title={`${dayjs(item.day).format('DD.MM.YYYY')}: ${formatNumber(item.visits)} визитов, `
            + `${formatNumber(item.uniques)} уникальных`}
        >
          <div className='visitor-stats__bar-slot'>
            <div
              className='visitor-stats__bar'
              style={{ height: `${Math.max((item.visits / max) * 100, 2)}%` }}
            />
          </div>
        </Tooltip>
      ))}
    </div>
  );
}

function SourceTable({
  rows, loading, totalVisits, onCopy
}) {
  return (
    <div className='visitor-stats__sources'>
      <Table size='small' stickyHeader>
        <TableHead>
          <TableRow>
            <TableCell>Источник</TableCell>
            <TableCell align='right'>Визиты</TableCell>
            <TableCell align='right'>Доля</TableCell>
            <TableCell align='right'>Уникальные</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {(() => {
            if (loading) {
              return Array.from({ length: SKELETON_ROWS }).map((_, index) => (
                // eslint-disable-next-line react/no-array-index-key
                <TableRow key={`skeleton-${index}`}>
                  {Array.from({ length: 4 }).map((__, cell) => (
                    // eslint-disable-next-line react/no-array-index-key
                    <TableCell key={`skeleton-cell-${cell}`}>
                      <Skeleton animation='wave' variant='text' />
                    </TableCell>
                  ))}
                </TableRow>
              ));
            }
            if (!rows.length) {
              return (
                <TableRow>
                  <TableCell colSpan={4} align='center' className='visitor-stats__empty'>
                    Нет данных
                  </TableCell>
                </TableRow>
              );
            }
            return rows.map((row) => (
              <TableRow key={row.referer} hover>
                <TableCell className='visitor-stats__source'>
                  <Tooltip title='Нажмите, чтобы скопировать'>
                    <span
                      role='button'
                      tabIndex={0}
                      className='visitor-stats__source-name'
                      onClick={() => onCopy(row.referer)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onCopy(row.referer);
                        }
                      }}
                    >
                      {row.referer}
                    </span>
                  </Tooltip>
                </TableCell>
                <TableCell align='right'>{formatNumber(row.visits)}</TableCell>
                <TableCell align='right'>
                  {totalVisits ? `${((row.visits / totalVisits) * 100).toFixed(1)}%` : '—'}
                </TableCell>
                <TableCell align='right'>{formatNumber(row.uniques)}</TableCell>
              </TableRow>
            ));
          })()}
        </TableBody>
      </Table>
    </div>
  );
}

function copyToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }

  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    document.execCommand('copy');
    return Promise.resolve();
  } catch (error) {
    return Promise.reject(error);
  } finally {
    document.body.removeChild(area);
  }
}

export default function VisitorStats(props) {
  const { isOpen, onClose, notify } = props;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [days, setDays] = useState(30);
  const [filter, setFilter] = useState('');

  const load = (range) => {
    setLoading(true);
    api
      .stats({ days: range })
      .then((result) => {
        setData(result);
        setLoading(false);
      })
      .catch((error) => {
        console.error(error);
        setLoading(false);
      });
  };

  useEffect(() => {
    if (isOpen) {
      load(days);
    }
  }, [isOpen, days]);

  const daily = data && Array.isArray(data.daily) ? data.daily : [];
  const sources = data && Array.isArray(data.hosts) ? data.hosts : [];

  const handleCopy = (text) => {
    copyToClipboard(text)
      .then(() => notify(`Скопировано: ${text}`))
      .catch((error) => {
        console.error(error);
        notify('Не удалось скопировать');
      });
  };

  const query = filter.trim().toLowerCase();
  const visibleSources = query
    ? sources.filter((row) => row.referer.toLowerCase().includes(query))
    : sources;

  return (
    <Dialog open={isOpen} onClose={onClose} fullWidth maxWidth={false} className='visitor-stats'>
      <DialogTitle className='visitor-stats__title'>
        Статистика посещений
        <IconButton onClick={onClose} className='visitor-stats__close'>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent className='visitor-stats__content'>
        <div className='visitor-stats__toolbar'>
          <ToggleButtonGroup
            size='small'
            exclusive
            value={days}
            onChange={(e, value) => {
              if (value !== null) {
                setDays(value);
              }
            }}
          >
            {RANGES.map((range) => (
              <ToggleButton key={range.value} value={range.value}>
                {range.label}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <IconButton onClick={() => load(days)} title='Обновить'>
            <RefreshIcon />
          </IconButton>
        </div>

        <div className='visitor-stats__summary'>
          <SummaryTile label='Визитов' value={data && data.visits} loading={loading} />
          <SummaryTile label='Уникальных IP' value={data && data.uniques} loading={loading} />
          <SummaryTile label='Источников' value={sources.length} loading={loading} />
        </div>

        {loading ? (
          <Skeleton animation='wave' variant='rectangular' height={140} />
        ) : (
          <DailyChart daily={daily} />
        )}

        <div className='visitor-stats__sources-header'>
          <div className='visitor-stats__sources-title'>
            Источники
            {!loading && sources.length > 0 && (
              <span className='visitor-stats__count'>
                {query ? `${visibleSources.length} из ${sources.length}` : sources.length}
              </span>
            )}
          </div>
          <TextField
            size='small'
            label='Фильтр по источнику'
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className='visitor-stats__filter'
          />
        </div>

        <SourceTable
          rows={visibleSources}
          loading={loading}
          totalVisits={data && data.visits}
          onCopy={handleCopy}
        />
      </DialogContent>
    </Dialog>
  );
}
