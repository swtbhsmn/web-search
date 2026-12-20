import { Box, Button, Typography } from "@mui/material";
import { Link as RouterLink } from "react-router-dom";
import { Logo } from "../components/Logo";

export default function NotFound() {
  return (
    <Box sx={{ minHeight: "100vh", display: "grid", placeItems: "center", textAlign: "center", p: 3 }}>
      <Box>
        <Logo />
        <Typography variant="h2" sx={{ mt: 4 }}>404</Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>This page does not exist.</Typography>
        <Button component={RouterLink} to="/" variant="contained">Back to home</Button>
      </Box>
    </Box>
  );
}
