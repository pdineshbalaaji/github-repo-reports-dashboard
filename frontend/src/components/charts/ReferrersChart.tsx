import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import type { TrafficResponse, ReferrersRecord } from '../../api/types';

interface ReferrersChartProps {
  data: TrafficResponse<ReferrersRecord>[];
}

interface AggregatedReferrer {
  referrer: string;
  count: number;
  uniques: number;
}

export default function ReferrersChart({ data }: ReferrersChartProps) {
  const map = new Map<string, AggregatedReferrer>();
  for (const repo of data) {
    for (const rec of repo.data) {
      for (const ref of rec.referrers) {
        const existing = map.get(ref.referrer);
        if (existing) {
          existing.count += ref.count;
          existing.uniques += ref.uniques;
        } else {
          map.set(ref.referrer, { ...ref });
        }
      }
    }
  }
  const aggregated = Array.from(map.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  if (aggregated.length === 0) return <div>No referrer data available.</div>;

  return (
    <div>
      <h3>Top Referrers</h3>
      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={aggregated}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="referrer" />
          <YAxis />
          <Tooltip />
          <Legend />
          <Bar dataKey="count" name="Count" fill="#8884d8" />
          <Bar dataKey="uniques" name="Uniques" fill="#82ca9d" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
