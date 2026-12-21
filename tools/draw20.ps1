Add-Type -AssemblyName System.Drawing
$dest=(Get-Location).Path
foreach($scale in @(1,0.22)){
$b=[Drawing.Bitmap]::new([int](2500*$scale),[int](1686*$scale))
$g=[Drawing.Graphics]::FromImage($b)
$g.SmoothingMode='AntiAlias'
$g.InterpolationMode='HighQualityBicubic'
$g.TextRenderingHint='AntiAliasGridFit'
$g.ScaleTransform($scale,$scale)
function Ink($hex){[Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($hex))}
function Tile($x,$y,$color){
$p=[Drawing.Drawing2D.GraphicsPath]::new()
$p.AddArc($x,$y,135,135,180,90);$p.AddArc(($x+1051),$y,135,135,270,90);$p.AddArc(($x+1051),($y+644),135,135,0,90);$p.AddArc($x,($y+644),135,135,90,90);$p.CloseFigure();$g.FillPath((Ink $color),$p)
}
$g.Clear([Drawing.ColorTranslator]::FromHtml('#FFFDF6'))
$f=[Drawing.Font]::new('Microsoft JhengHei',140,[Drawing.FontStyle]::Bold,[Drawing.GraphicsUnit]::Pixel)
$fmt=[Drawing.StringFormat]::new();$fmt.Alignment='Center'
foreach($i in 0..3){
$x=1250*($i%2);$y=843*[math]::Floor($i/2)
Tile ($x+32) ($y+42) '#EADFCF'
Tile ($x+32) ($y+28) @('#FFE8C4','#FFDBD1','#D6EDE2','#FFF0AF')[$i]
$file=@('meal','snack','today','welcome')[$i]
if($i -eq 3){
$g.TranslateTransform($x+625,$y+305)
$pen=[Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#523D31'),15);$pen.LineJoin='Round'
$g.FillRectangle((Ink '#FFF9EE'),-144,-40,288,185)
$g.DrawRectangle($pen,-144,-40,288,185)
$roof=[Drawing.Point[]]@([Drawing.Point]::new(-190,-35),[Drawing.Point]::new(0,-186),[Drawing.Point]::new(190,-35))
$g.FillPolygon((Ink '#D87B53'),$roof);$g.DrawPolygon($pen,$roof)
$g.FillEllipse((Ink '#266456'),-46,49,92,62)
foreach($j in -1,0,1){$g.FillEllipse((Ink '#266456'),(48*$j-18),(15*[math]::Abs($j)-4),36,43)}
if($scale -eq 1){$iconHome=$b.Clone([Drawing.Rectangle]::new(($x+375),($y+55),500,500),$b.PixelFormat);$iconHome.Save("$dest/work/site/home20.png",[Drawing.Imaging.ImageFormat]::Png)}
$g.TranslateTransform(-($x+625),-($y+305))
}else{
$a=[Drawing.Image]::FromFile("$dest/work/02_Art/files/$file.png")
$g.DrawImage($a,[Drawing.Rectangle]::new(($x+366),($y+40),518,518));$a.Dispose()}
$g.DrawString(@('餵過飯了','給了零食','今天吃了啥','我的家庭')[$i],$f,(Ink '#50392F'),[Drawing.PointF]::new(($x+625),($y+537)),$fmt)
}
$path=if($scale -eq 1){'work/site/diary20.png'}else{'outputs/LINE_UI20.png'}
$b.Save("$dest/$path",[Drawing.Imaging.ImageFormat]::Png);$g.Dispose();$b.Dispose()
}

