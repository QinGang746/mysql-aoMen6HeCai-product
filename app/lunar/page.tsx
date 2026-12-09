'use client';
import { Card, Alert, Table, TableHead, TableRow, TableCell, TableBody } from '@mui/material';
import { useApi } from '@/components/useApi';

export default function Lunar() {
  const { data, error } = useApi('/api/lunar');
  if (error) return <Alert severity="error">{error}</Alert>;
  return (
    <Card><Table>
      <TableHead><TableRow><TableCell>农历年</TableCell><TableCell>干支</TableCell><TableCell>春节</TableCell><TableCell>开奖期数</TableCell></TableRow></TableHead>
      <TableBody>
        {(data?.rows ?? []).map((r: any) => (
          <TableRow key={r.lunar_year}><TableCell>{r.lunar_year}</TableCell><TableCell>{r.ganzhi}</TableCell><TableCell>{r.spring_festival}</TableCell><TableCell>{r.draws}</TableCell></TableRow>
        ))}
      </TableBody>
    </Table></Card>
  );
}
