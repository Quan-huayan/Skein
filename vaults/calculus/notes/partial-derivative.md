# 偏导数

固定其它变量，只对一个变量求导。

## 定义

$$
\frac{\partial f}{\partial x}(x,y)
=\lim_{h\to 0}\frac{f(x+h,y)-f(x,y)}{h}.
$$

几何上，它是曲面与平面 $y=\text{常数}$ 的交线在该点的切线斜率。

## 梯度

$$
\nabla f=\left(\frac{\partial f}{\partial x},\frac{\partial f}{\partial y}\right).
$$

梯度指向函数增长最快的方向，其长度是最大方向导数。

## 高阶与混合偏导

若二阶混合偏导连续，则

$$
\frac{\partial^2 f}{\partial x\,\partial y}
=\frac{\partial^2 f}{\partial y\,\partial x}.
$$

## 与一元导数的关系

偏导数把 [[导数]] 的思想逐个变量应用；但它只沿坐标轴方向，完整的可微性需要线性近似存在。[[多元函数]] 的极值、[[多重积分]] 的换元都依赖偏导数。
