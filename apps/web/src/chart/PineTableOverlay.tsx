/**
 * PineTableOverlay
 * Non-blocking 9-point grid overlay for Pine Script table.new rendering
 */

import React, { useEffect, useState } from 'react';
import type { PineTableModel } from '@tradingopen/shared';
import { pineStudyBridge } from './pine-study-bridge';

const POSITION_CLASSES: Record<string, string> = {
  top_left: 'top-3 left-3 items-start justify-start',
  top_center: 'top-3 left-1/2 -translate-x-1/2 items-center justify-start',
  top_right: 'top-3 right-14 items-end justify-start', // Leave room for scales
  middle_left: 'top-1/2 -translate-y-1/2 left-3 items-start justify-center',
  middle_center: 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 items-center justify-center',
  middle_right: 'top-1/2 -translate-y-1/2 right-14 items-end justify-center',
  bottom_left: 'bottom-8 left-3 items-start justify-end',
  bottom_center: 'bottom-8 left-1/2 -translate-x-1/2 items-center justify-end',
  bottom_right: 'bottom-8 right-14 items-end justify-end',
};

const TEXT_SIZES: Record<string, string> = {
  tiny: 'text-[9px] leading-tight px-1 py-0.5',
  small: 'text-[11px] leading-normal px-2 py-1',
  normal: 'text-xs leading-normal px-2.5 py-1',
  large: 'text-sm font-semibold px-3 py-1.5',
  huge: 'text-base font-bold px-4 py-2',
};

export const PineTableOverlay: React.FC<{ chartId?: string }> = ({ chartId }) => {
  const [table, setTable] = useState<PineTableModel | null>(null);

  useEffect(() => {
    return pineStudyBridge.subscribeTableChanges((newTable) => {
      setTable(newTable);
    }, chartId);
  }, [chartId]);

  if (!table || table.rows === 0 || table.columns === 0) {
    return null;
  }

  const posClass = POSITION_CLASSES[table.position] || POSITION_CLASSES.top_right;

  // Build grid matrix of cells
  const grid: (typeof table.cells[0] | undefined)[][] = Array.from(
    { length: table.rows },
    () => Array.from({ length: table.columns }, () => undefined)
  );

  for (const cell of table.cells) {
    if (cell.row < table.rows && cell.column < table.columns) {
      grid[cell.row][cell.column] = cell;
    }
  }

  return (
    <div className="absolute inset-0 pointer-events-none z-20 overflow-hidden">
      <div className={`absolute flex flex-col pointer-events-auto ${posClass}`}>
        <div
          className="rounded shadow-xl overflow-hidden backdrop-blur-sm border transition-all"
          style={{
            backgroundColor: table.bgcolor || 'rgba(30, 34, 45, 0.85)',
            borderColor: table.borderColor || table.frameColor || '#2a2e39',
            borderWidth: `${table.borderWidth || table.frameWidth || 1}px`,
          }}
        >
          <table className="border-collapse text-left">
            <tbody>
              {grid.map((rowCells, rIdx) => (
                <tr key={rIdx} className="border-b border-[#2a2e39]/50 last:border-b-0">
                  {rowCells.map((cell, cIdx) => {
                    const sizeClass = cell?.textSize ? TEXT_SIZES[cell.textSize] : TEXT_SIZES.normal;
                    const alignClass =
                      cell?.textAlign === 'center'
                        ? 'text-center'
                        : cell?.textAlign === 'right'
                        ? 'text-right'
                        : 'text-left';

                    return (
                      <td
                        key={cIdx}
                        className={`font-mono border-r border-[#2a2e39]/50 last:border-r-0 ${sizeClass} ${alignClass}`}
                        style={{
                          backgroundColor: cell?.bgcolor || 'transparent',
                          color: cell?.textColor || '#d1d4dc',
                        }}
                        title={cell?.tooltip}
                      >
                        {cell?.text || ''}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
