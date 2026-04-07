import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import type { TrafficResponse, ViewsRecord } from '../../api/types';

interface ViewsChartProps {
  data: TrafficResponse<ViewsRecord>[];
}

export default function ViewsChart({ data }: ViewsChartProps) {
  const records = data.flatMap((r) => r.data).sort((a, b) => a.date.localeCompare(b.date));

  if (records.length === 0) return <div>No views data available.</div>;

  return (
    <div>
      <h3>Views</h3>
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
