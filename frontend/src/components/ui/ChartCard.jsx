function ChartCard({ title, children }) {
  return (
    <div className="chart-card">
      {title && <h3>{title}</h3>}
      {children}
    </div>
  );
}

export default ChartCard;
