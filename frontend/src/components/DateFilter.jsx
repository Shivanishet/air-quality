function DateFilter({ startDate, endDate, setStartDate, setEndDate, onApply }) {
  return (
    <div className="date-filter">
      <div>
        <label>Start Date</label>
        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
        />
      </div>

      <div>
        <label>End Date</label>
        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
        />
      </div>

      <button onClick={onApply}>Apply Filter</button>
    </div>
  );
}

export default DateFilter;