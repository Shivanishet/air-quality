function StatCard({ label, value, detail }) {
  return (
    <div className="stat-card">
      <span>{label}</span>
      <strong>{value ?? "--"}</strong>
      {detail && <small>{detail}</small>}
    </div>
  );
}

export default StatCard;
