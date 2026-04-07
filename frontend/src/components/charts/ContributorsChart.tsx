import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import type { StatsResponse, ContributorsRecord } from '../../api/types';

interface ContributorsChartProps {
  data: StatsResponse<ContributorsRecord>[];
}

interface AggregatedContributor {
  author: string;
  totalCommits: number;
}

export default function ContributorsChart({ data }: ContributorsChartProps) {
  const map = new Map<string, number>();
  for (const repo of data) {
    for (const rec of repo.data) {
      for (const c of rec.contributors) {
        map.set(c.author, (map.get(c.author) ?? 0) + c.totalCommits);
      }
    }
  }
  const aggregated: AggregatedContributor[] = Array.from(map.entries())
    .map(([author, totalCommits]) => ({ author, totalCommits }))
    .sort((a, b) => b.totalCommits - a.totalCommits)
    .slice(0, 10);

  if (aggregated.length === 0) return <div>No contributors data available.</div>;

  return (
    <div>
      <h3>Top Contributors</h3>
      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={aggregated}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="author" />
          <YAxis />
          <Tooltip />
          <Legend />
          <Bar dataKey="totalCommits" name="Commits" fill="#8884d8" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
