import { createSlice } from '@reduxjs/toolkit';

const visitorStatsSlice = createSlice({
  name: 'visitorStats',
  initialState: {
    isOpen: false
  },
  reducers: {
    open(state) {
      state.isOpen = true;
    },
    close(state) {
      state.isOpen = false;
    }
  }
});

export const { open, close } = visitorStatsSlice.actions;
export default visitorStatsSlice.reducer;
