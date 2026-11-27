// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// The product logo, drawn in code so it is sharp in every size (tab icon and plugin icon).
// Design: two records (left) flow together into one merged record (right) on a violet-blue tile.
// Same geometry as WebUI/src/Logo.tsx and the PNG icons in MolyomMergeDescription.cs (100x100 design grid).

using System;
using System.Drawing;
using System.Drawing.Drawing2D;

namespace Molyom.Merge
{
    public static class Logo
    {
        public static readonly Color GradientStart = Color.FromArgb(124, 58, 237);   // #7C3AED violet
        public static readonly Color GradientEnd = Color.FromArgb(37, 99, 235);      // #2563EB blue

        public static Bitmap Render(int size)
        {
            var bmp = new Bitmap(size, size);
            using (var g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                g.Clear(Color.Transparent);
                var k = size / 100f;
                PointF P(float x, float y) => new PointF(x * k, y * k);

                using (var tile = RoundedRect(new RectangleF(0, 0, size - 1, size - 1), 22 * k))
                using (var brush = new LinearGradientBrush(new PointF(0, 0), new PointF(size, size), GradientStart, GradientEnd))
                {
                    g.FillPath(brush, tile);
                }
                using (var pen = new Pen(Color.FromArgb(235, 255, 255, 255), Math.Max(1.4f, 7 * k)) { StartCap = LineCap.Round, EndCap = LineCap.Round })
                {
                    g.DrawBezier(pen, P(27, 29), P(52, 29), P(50, 50), P(73, 50));
                    g.DrawBezier(pen, P(27, 71), P(52, 71), P(50, 50), P(73, 50));
                }
                using (var white = new SolidBrush(Color.White))
                {
                    Circle(g, white, P(27, 29), 10 * k);
                    Circle(g, white, P(27, 71), 10 * k);
                    Circle(g, white, P(73, 50), 15 * k);
                }
                using (var inner = new SolidBrush(Color.FromArgb(80, 78, 236)))
                {
                    Circle(g, inner, P(73, 50), 6 * k);
                }
            }
            return bmp;
        }

        private static void Circle(Graphics g, Brush brush, PointF center, float radius) =>
            g.FillEllipse(brush, center.X - radius, center.Y - radius, radius * 2, radius * 2);

        public static GraphicsPath RoundedRect(RectangleF r, float radius)
        {
            var d = Math.Max(1f, radius * 2f);
            var path = new GraphicsPath();
            path.AddArc(r.X, r.Y, d, d, 180, 90);
            path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }
    }
}
