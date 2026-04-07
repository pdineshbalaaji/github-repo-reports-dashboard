import { useState } from 'react';

interface DateRangeFilterProps {
  startDate: string;
  endDate: string;
  onChange: (start: string, end: string) => void;
}

export default function DateRangeFilter({ startDate, endDate, onChange }: DateRangeFilterProps) {
  const [start, setStart] = useState(startDate);
  const [end, setEnd] = useState(endDate);

  const handleStartChange = (value: string) => {
    setStart(value);
    onChange(value, end);
  };

  const handleEndChange = (value: string) => {
    setEnd(value);
    onChange(start, value);
  };

  return (
    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
      <label>
        From:{' '}
        <input type="date" value={start} onChange={(e) => handleStartChange(e.target.value)} />
      </label>
      <label>
        To:{' '}
        <input type="date" value={end} onChange={(e) => handleEndChange(e.target.value)} />
      </label>
    </div>
  );
}
