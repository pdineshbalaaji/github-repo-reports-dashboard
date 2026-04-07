import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import type { TrafficResponse, PathsRecord } from '../../api/types';

interface PathsChartProps {
  data: TrafficResponse<PathsRecord>[];
}

interface AggregatedPath {
  path: string;
  count: number;
  uniques: number;
}

export default function PathsChart({ data }: PathsChartProps) {
  const map = new Map<string, AggregatedPath>();
  for (const repo of data) {
    for (const rec of repo.data) {
      for (const p of rec.paths) {
        const existing = map.get(p.path);
        if (existing) {
          existing.count += p.count;
          existing.uniques += p.uniques;
        } else {
          map.set(p.path, { path: p.path, count: p.count, uniques: p.uniques });
        }
      }
    }
  }
  const aggregated = Array.from(map.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  if (aggregated.length === 0) return <div>No paths data available.</div>;

  return (
    <div>
      <h3>Top Paths</h3>
      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={aggregated}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="path" />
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
