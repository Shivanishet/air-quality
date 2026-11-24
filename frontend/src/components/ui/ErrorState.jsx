function ErrorState({ message }) {
  if (!message) return null;

  return (
    <div className="error-banner" role="alert">
      {message}
    </div>
  );
}

export default ErrorState;
