interface LoadingSkeletonProps {
  variant?: 'card' | 'table' | 'page';
  count?: number;
}

export function LoadingSkeleton({ variant = 'card', count }: LoadingSkeletonProps) {
  if (variant === 'table') {
    const rows = count ?? 5;
    return (
      <div className="space-y-2">
        <div className="animate-pulse bg-gray-200 h-10 rounded-lg" />
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="animate-pulse bg-gray-100 h-12 rounded-lg" />
        ))}
      </div>
    );
  }

  if (variant === 'page') {
    return (
      <div className="space-y-4">
        <div className="animate-pulse bg-gray-200 h-8 w-48 rounded-lg" />
        <div className="animate-pulse bg-gray-200 h-64 rounded-xl" />
      </div>
    );
  }

  const items = count ?? 1;
  if (items === 1) {
    return <div className="animate-pulse bg-gray-200 rounded-xl h-32" />;
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {Array.from({ length: items }, (_, i) => (
        <div key={i} className="animate-pulse bg-gray-200 rounded-xl h-32" />
      ))}
    </div>
  );
}
