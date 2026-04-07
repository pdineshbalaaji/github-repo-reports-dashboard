import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import type { StatsResponse, CommitsRecord } from '../../api/types';

interface CommitActivityChartProps {
  data: StatsResponse<CommitsRecord>[];
}

export default function CommitActivityChart({ data }: CommitActivityChartProps) {
  const records = data
    .flatMap((r) => r.data)
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart));

  if (records.length === 0) return <div>No commit activity data available.</div>;

  return (
    <div>
      <h3>Commit Activity</h3>
      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={records}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="weekStart" />
          <YAxis />
          <Tooltip />
          <Legend />
          <Line type="monotone" dataKey="totalCommits" name="Commits" stroke="#8884d8" />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
