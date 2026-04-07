import type { SummaryResponse } from '../api/types';

interface SummaryCardsProps {
  data: SummaryResponse | null;
  loading: boolean;
}

const cardStyle: React.CSSProperties = {
  flex: '1 1 180px',
  padding: '16px',
  border: '1px solid #ddd',
  borderRadius: '8px',
  textAlign: 'center',
};

export default function SummaryCards({ data, loading }: SummaryCardsProps) {
  if (loading) return <div>Loading summary...</div>;
  if (!data) return null;

  const items = [
    { label: 'Total Views', value: data.totalViews },
    { label: 'Total Clones', value: data.totalClones },
    { label: 'Unique Visitors', value: data.totalUniqueVisitors },
    { label: 'Unique Cloners', value: data.totalUniqueCloners },
  ];

  return (
    <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
      {items.map((item) => (
        <div key={item.label} style={cardStyle}>
          <div style={{ fontSize: '24px', fontWeight: 'bold' }}>{item.value.toLocaleString()}</div>
          <div style={{ color: '#666', marginTop: '4px' }}>{item.label}</div>
        </div>
      ))}
    </div>
  );
}
