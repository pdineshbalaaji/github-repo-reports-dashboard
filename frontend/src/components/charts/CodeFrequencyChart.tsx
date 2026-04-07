import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import type { StatsResponse, CodeFrequencyRecord } from '../../api/types';

interface CodeFrequencyChartProps {
  data: StatsResponse<CodeFrequencyRecord>[];
}

export default function CodeFrequencyChart({ data }: CodeFrequencyChartProps) {
  const records = data
    .flatMap((r) => r.data)
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart));

  if (records.length === 0) return <div>No code frequency data available.</div>;

  return (
    <div>
      <h3>Code Frequency</h3>
      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={records}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="weekStart" />
          <YAxis />
          <Tooltip />
          <Legend />
          <Line type="monotone" dataKey="additions" name="Additions" stroke="#82ca9d" />
          <Line type="monotone" dataKey="deletions" name="Deletions" stroke="#ff7300" />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
