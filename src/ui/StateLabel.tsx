import React from 'react';
import { CheckCircle2, Clock, Loader2, PauseCircle, XCircle, AlertTriangle } from 'lucide-react';

export function StateLabel({ status }: { status: string }) {
  switch (status) {
    case 'active':
    case 'finalized':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#18794E] dark:text-emerald-400 whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span className="capitalize">{status}</span>
        </span>
      );
    case 'scheduled':
    case 'included':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D9481F] dark:text-[#EA582B] whitespace-nowrap">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span className="capitalize">{status}</span>
        </span>
      );
    case 'pending':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span>Pending</span>
        </span>
      );
    case 'completed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#111214] dark:text-[#F2EFE9] whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>Completed</span>
        </span>
      );
    case 'stopped':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
          <PauseCircle className="h-3.5 w-3.5 shrink-0" />
          <span>Stopped</span>
        </span>
      );
    case 'failed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C22727] dark:text-red-400 whitespace-nowrap">
          <XCircle className="h-3.5 w-3.5 shrink-0" />
          <span>Failed</span>
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57585C] dark:text-neutral-400 whitespace-nowrap">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{status}</span>
        </span>
      );
  }
}
