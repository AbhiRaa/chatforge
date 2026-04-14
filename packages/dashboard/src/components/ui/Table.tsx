import type { ReactNode } from 'react';

interface TableProps {
  children: ReactNode;
  className?: string;
}

interface RowProps {
  children: ReactNode;
  onClick?: () => void;
  className?: string;
}

interface CellProps {
  children: ReactNode;
  className?: string;
}

export function Table({ children, className = '' }: TableProps) {
  return (
    <div className="overflow-x-auto">
      <table className={`w-full ${className}`}>{children}</table>
    </div>
  );
}

function Head({ children }: { children: ReactNode }) {
  return <thead className="bg-gray-50">{children}</thead>;
}

function Body({ children }: { children: ReactNode }) {
  return <tbody className="divide-y divide-gray-200">{children}</tbody>;
}

function Row({ children, onClick, className = '' }: RowProps) {
  return (
    <tr
      onClick={onClick}
      className={`hover:bg-gray-50 ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      {children}
    </tr>
  );
}

function HeaderCell({ children, className = '' }: CellProps) {
  return (
    <th
      className={`text-left px-5 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider ${className}`}
    >
      {children}
    </th>
  );
}

function Cell({ children, className = '' }: CellProps) {
  return (
    <td className={`px-5 py-4 text-sm text-gray-700 ${className}`}>
      {children}
    </td>
  );
}

Table.Head = Head;
Table.Body = Body;
Table.Row = Row;
Table.HeaderCell = HeaderCell;
Table.Cell = Cell;
