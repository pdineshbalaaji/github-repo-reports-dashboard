import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import type { TrafficResponse, ClonesRecord } from '../../api/types';

interface ClonesChartProps {
  data: TrafficResponse<ClonesRecord>[];
}

export default function ClonesChart({ data }: ClonesChartProps) {
  const records = data.flatMap((r) => r.data).sort((a, b) => a.date.localeCompare(b.date));

  if (records.length === 0) return <div>No clones data available.</div>;

  return (
    <div>
      <h3>Clones</h3>
      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={records}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="date" />
          <YAxis />
          <Tooltip />
          <Legend />
          <Line type="monotone" dataKey="count" name="Total" stroke="#8884d8" />
          <Line type="monotone" dataKey="uniques" name="Unique" stroke="#82ca9d" />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
