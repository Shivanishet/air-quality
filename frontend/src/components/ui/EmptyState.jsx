function EmptyState({ message = "No data available for this view." }) {
  return <div className="empty-state">{message}</div>;
}

export default EmptyState;
